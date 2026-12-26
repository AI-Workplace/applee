# The optional LLM track: training and serving. Build from the project folder:
#   docker build -f llm/Dockerfile -t applee-llm .
# The image is several gigabytes, mostly PyTorch and its GPU libraries.
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 MLFLOW_DISABLE_TELEMETRY=true
COPY llm/requirements.txt llm/
RUN pip install --no-cache-dir -r llm/requirements.txt
COPY llm ./llm
COPY server/data/*.txt server/data/
CMD ["python", "llm/train.py", "--help"]
