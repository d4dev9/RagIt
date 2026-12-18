# RagIt

RagIt procesa documentos PDF y responde preguntas con citas de página. Los PDFs
y sus fragmentos se aíslan por sesión anónima.

## Requisitos

- Node.js compatible con Next.js 16
- pnpm 12
- Docker con Docker Compose
- PostgreSQL con la extensión pgvector
- Credenciales de un proveedor compatible con la API de embeddings y un modelo
  compatible con la API de chat

El repositorio no incluye claves ni fija modelos concretos. Configura tus
propios proveedores y modelos en el archivo `.env`.

## Inicio local

1. Crea `.env` a partir de `.env.example` y completa tus variables:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Inicia PostgreSQL:

   ```sh
   docker compose up -d
   ```

3. Aplica las migraciones:

   ```sh
   pnpm db:migrate
   ```

4. Inicia la aplicación:

   ```sh
   pnpm dev
   ```

5. En una segunda terminal, inicia el worker de ingesta:

   ```sh
   pnpm worker:ingest
   ```

El servidor web recibe PDFs y preguntas; el worker los procesa de forma
asíncrona. Los embeddings se generan con el proveedor configurado mediante
`EMBEDDING_API_KEY`, `EMBEDDING_BASE_URL` y `EMBEDDING_MODEL_NAME`. Las
respuestas usan `ANSWER_MODEL_API_KEY`, `ANSWER_MODEL_BASE_URL` y
`ANSWER_MODEL_NAME`. El proveedor de embeddings debe admitir la propiedad
`dimensions` y devolver vectores de 768 dimensiones.

Al cambiar el modelo de embeddings, reindexa los fragmentos antes de volver a
preguntar:

```sh
pnpm reindex
```