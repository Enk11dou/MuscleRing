FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements-cloud.txt /app/requirements-cloud.txt
RUN pip install --no-cache-dir -r requirements-cloud.txt && useradd --uid 10001 --create-home app
COPY --chown=app:app backend /app/backend
COPY --chown=app:app dist /app/dist
USER app
EXPOSE 9000
CMD ["python", "-m", "uvicorn", "backend.cloud_entry:create_cloud_app", "--factory", "--host", "0.0.0.0", "--port", "9000", "--workers", "1", "--no-proxy-headers", "--no-access-log"]
