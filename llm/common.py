"""Loading models and turning a question into tokens. Shared by train.py and chat.py."""
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

DEFAULT_MODEL = "Qwen/Qwen3-0.6B"


def pick_device(wanted="auto"):
    if wanted != "auto":
        return wanted
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def compute_dtype(device):
    # Older NVIDIA cards (such as the free T4 in cloud notebooks) lack bfloat16
    if device == "cuda" and not torch.cuda.is_bf16_supported():
        return torch.float16
    return torch.bfloat16


def load_tokenizer(name, revision=None):
    tok = AutoTokenizer.from_pretrained(name, revision=revision)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    if not tok.chat_template:
        raise SystemExit(f"{name} has no chat template. Use a chat or instruct model.")
    return tok


def load_model(name, quant, device, revision=None):
    """quant "4bit" stores the weights as 4-bit NF4 (the Q in QLoRA); "none" does not."""
    # trust_remote_code is left off, so a model repository cannot run its own code here
    kwargs = {"revision": revision, "device_map": {"": 0 if device == "cuda" else device}}
    if quant == "4bit":
        if device == "mps":
            raise SystemExit("4-bit is not tested on Apple GPUs here. Add --quant none or --device cpu.")
        kwargs["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=compute_dtype(device),
        )
    else:
        kwargs["dtype"] = torch.float32 if device == "cpu" else compute_dtype(device)
    return AutoModelForCausalLM.from_pretrained(name, **kwargs)


def prompt_ids(tok, question):
    """The exact tokens the model sees before it starts to answer."""
    text = tok.apply_chat_template(
        [{"role": "user", "content": question}],
        tokenize=False,
        add_generation_prompt=True,
        enable_thinking=False,  # Qwen3 writes long reasoning first unless this is off
    )
    return tok(text, add_special_tokens=False)["input_ids"]


@torch.no_grad()
def generate(model, tok, question, max_new_tokens=128):
    device = next(model.parameters()).device
    ids = torch.tensor([prompt_ids(tok, question)], device=device)
    out = model.generate(
        input_ids=ids,
        attention_mask=torch.ones_like(ids),
        max_new_tokens=max_new_tokens,
        do_sample=False,  # the same question gives the same answer
        temperature=None,
        top_p=None,
        top_k=None,
        pad_token_id=tok.pad_token_id,
        eos_token_id=tok.eos_token_id,
        use_cache=True,
    )
    return tok.decode(out[0, ids.shape[1]:], skip_special_tokens=True).strip()
