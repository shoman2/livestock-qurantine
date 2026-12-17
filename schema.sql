CREATE TABLE IF NOT EXISTS cattle_stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sido TEXT NOT NULL,
  sigungu TEXT NOT NULL,
  hanwoo_farms INTEGER NOT NULL DEFAULT 0,
  hanwoo_heads INTEGER NOT NULL DEFAULT 0,
  beef_farms INTEGER NOT NULL DEFAULT 0,
  beef_heads INTEGER NOT NULL DEFAULT 0,
  total_farms INTEGER NOT NULL DEFAULT 0,
  total_heads INTEGER NOT NULL DEFAULT 0,
  reference_month TEXT NOT NULL,
  data_source TEXT NOT NULL DEFAULT '가축위생방역지원본부(초기적재)',
  updated_at TEXT NOT NULL,
  UNIQUE(sido, sigungu)
);

CREATE TABLE IF NOT EXISTS simulation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  disease_type TEXT NOT NULL,
  target_regions_json TEXT NOT NULL,
  outbreak_farms INTEGER NOT NULL,
  culling_heads INTEGER NOT NULL,
  vaccine_target_heads INTEGER NOT NULL,
  reserve_rate REAL NOT NULL,
  vaccine_doses_needed INTEGER NOT NULL,
  vial_size INTEGER NOT NULL,
  vials_needed INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cattle_sido ON cattle_stats(sido);

CREATE TABLE IF NOT EXISTS ingestion_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  source_detail TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  upserted_regions INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'SUCCESS',
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
