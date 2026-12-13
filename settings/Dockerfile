FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN mkdir -p /state && chown 1000:1000 /state
COPY settings/server.py ./server.py
USER 1000:1000
EXPOSE 8921
CMD ["python", "server.py"]
