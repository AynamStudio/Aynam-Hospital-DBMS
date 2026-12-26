create table if not exists hospital_documents (
  id text primary key,
  content_base64 text not null,
  updated_at timestamptz not null default now()
);
