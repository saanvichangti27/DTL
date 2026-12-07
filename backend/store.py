"""Storage layer: Supabase (Postgres + Storage) or a local JSON + folder fallback.

Both stores expose the same small API:
    insert(table, row) / get(table, id) / update(table, id, patch) / delete(table, id)
    find(table, **equals) -> list[row]
    put_file(path, data, content_type) / get_file(path) -> bytes | None / delete_file(path)
"""
import json
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import config

TABLES = ("users", "patients", "studies", "appointments", "visits", "prescriptions",
          "documents", "notifications")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


class LocalStore:
    kind = "local"

    def __init__(self, root: Path):
        self.root = root
        self.files = root / "files"
        self.files.mkdir(parents=True, exist_ok=True)
        self.db_path = root / "db.json"
        self._lock = threading.RLock()
        self._db = {t: {} for t in TABLES}
        if self.db_path.exists():
            loaded = json.loads(self.db_path.read_text(encoding="utf-8"))
            for t in TABLES:
                self._db[t] = loaded.get(t, {})

    def _save(self):
        tmp = self.db_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._db, indent=1, default=str), encoding="utf-8")
        tmp.replace(self.db_path)

    def insert(self, table, row):
        with self._lock:
            row = {"id": new_id(), "created_at": now_iso(), **row}
            self._db[table][row["id"]] = row
            self._save()
            return dict(row)

    def get(self, table, id_):
        with self._lock:
            row = self._db[table].get(id_)
            return dict(row) if row else None

    def update(self, table, id_, patch):
        with self._lock:
            row = self._db[table].get(id_)
            if not row:
                return None
            row.update(patch)
            row["updated_at"] = now_iso()
            self._save()
            return dict(row)

    def delete(self, table, id_):
        with self._lock:
            self._db[table].pop(id_, None)
            self._save()

    def find(self, table, **equals):
        with self._lock:
            return [dict(r) for r in self._db[table].values()
                    if all(r.get(k) == v for k, v in equals.items())]

    def put_file(self, path, data, content_type="application/octet-stream"):
        p = self.files / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def get_file(self, path):
        p = self.files / path
        return p.read_bytes() if p.exists() else None

    def delete_file(self, path):
        (self.files / path).unlink(missing_ok=True)


class SupabaseStore:
    kind = "supabase"

    def __init__(self, url, key, bucket):
        from supabase import create_client
        self.client = create_client(url, key)
        self.bucket = bucket

    def insert(self, table, row):
        row = {"id": new_id(), "created_at": now_iso(), **row}
        res = self.client.table(table).insert(row).execute()
        return res.data[0]

    def get(self, table, id_):
        res = self.client.table(table).select("*").eq("id", id_).limit(1).execute()
        return res.data[0] if res.data else None

    def update(self, table, id_, patch):
        patch = {**patch, "updated_at": now_iso()}
        res = self.client.table(table).update(patch).eq("id", id_).execute()
        return res.data[0] if res.data else None

    def delete(self, table, id_):
        self.client.table(table).delete().eq("id", id_).execute()

    def find(self, table, **equals):
        q = self.client.table(table).select("*")
        for k, v in equals.items():
            q = q.is_(k, "null") if v is None else q.eq(k, v)
        return q.execute().data or []

    def put_file(self, path, data, content_type="application/octet-stream"):
        self.client.storage.from_(self.bucket).upload(
            path, data, {"content-type": content_type, "upsert": "true"})

    def get_file(self, path):
        try:
            return self.client.storage.from_(self.bucket).download(path)
        except Exception:
            return None

    def delete_file(self, path):
        try:
            self.client.storage.from_(self.bucket).remove([path])
        except Exception:
            pass


_store = None
_store_lock = threading.Lock()


def get_store():
    global _store
    with _store_lock:
        if _store is None:
            use_supabase = config.STORE_BACKEND == "supabase" or (
                config.STORE_BACKEND == "auto" and config.SUPABASE_URL and config.SUPABASE_KEY)
            if use_supabase:
                _store = SupabaseStore(config.SUPABASE_URL, config.SUPABASE_KEY, config.SUPABASE_BUCKET)
            else:
                _store = LocalStore(config.LOCAL_DATA_DIR)
        return _store
