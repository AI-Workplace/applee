# Putting a demo online

**Not done yet:** nothing has been deployed, and `render.yaml` has not been used on Render.
The two settings below were tried with the same containers in plain Docker.

## On Render

1. Push this project to your own GitHub repository.
2. In Render, choose **New > Blueprint** and pick the repository. It reads `render.yaml`.
3. It asks for two values. The expected addresses are
   `API_URL=https://applee-server.onrender.com` and
   `CORS_ORIGIN=https://applee-chat.onrender.com`.
4. After the first deploy, compare these with the addresses Render shows. If a name was
   taken they differ: correct the two values in the dashboard and redeploy both.
5. Check it: `bash scripts/smoke.sh <server address> <chat screen address>`.

## What the demo is

- Chat only. `PLATFORM` is not set, so nobody can upload or train.
- Public: anyone with the link can ask about everything in the built-in models. Do not
  put private text in `server/data` before deploying.
- Free services stop when unused, so the first visit after a pause is slow.
- Anyone can send ratings. They are lost on each restart, which is fine for a demo.
  Never train with `--feedback` on ratings from strangers without reading them first.
- The fine-tuned language model is not part of it.
