FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --create-home app && chown app /app
USER app
COPY . .
# Put the embedding model in the image, so a cold start does not download it.
ENV FASTEMBED_CACHE_PATH=/app/.models
RUN python -c "from core.embeddings import embed; embed('warm up')"
# Public by default: uploads, admin and chat history have no login yet.
ENV PUBLIC_MODE=true
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
