CREATE TABLE sites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  lat REAL, lng REAL, coords_approx INTEGER NOT NULL DEFAULT 0,
  country TEXT, region TEXT, description TEXT,
  extra TEXT NOT NULL DEFAULT '{}',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE species (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  common TEXT NOT NULL,
  scientific TEXT,
  aliases TEXT NOT NULL DEFAULT '[]',
  family TEXT, grp TEXT,
  description TEXT,
  wiki_title TEXT, wiki_summary TEXT, wiki_url TEXT, thumb_url TEXT, image_url TEXT,
  wiki_checked_at TEXT,
  needs_review INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE dives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  number INTEGER,
  demo INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  time_in TEXT,
  title TEXT,
  site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
  duration_min REAL, max_depth_m REAL, avg_depth_m REAL,
  water_temp_c REAL, air_temp_c REAL, visibility_m REAL,
  current TEXT, conditions TEXT, entry TEXT,
  gas TEXT, o2_pct REAL, start_bar REAL, end_bar REAL, tank TEXT,
  weight_kg REAL, suit TEXT,
  buddy TEXT, guide TEXT, operator TEXT, boat TEXT,
  computer TEXT, rating INTEGER,
  notes TEXT,
  profile TEXT,
  extra TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX dives_date ON dives(date);
CREATE INDEX dives_site ON dives(site_id);

CREATE TABLE sightings (
  dive_id INTEGER NOT NULL REFERENCES dives(id) ON DELETE CASCADE,
  species_id INTEGER NOT NULL REFERENCES species(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'explicit',
  count TEXT, note TEXT,
  PRIMARY KEY (dive_id, species_id)
);
CREATE INDEX sightings_species ON sightings(species_id);

CREATE TABLE media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dive_id INTEGER REFERENCES dives(id) ON DELETE CASCADE,
  species_id INTEGER REFERENCES species(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'image',
  role TEXT NOT NULL DEFAULT 'photo',
  r2_key TEXT, url TEXT, thumb_key TEXT,
  content_type TEXT, size INTEGER, width INTEGER, height INTEGER,
  caption TEXT, taken_at TEXT, sort INTEGER NOT NULL DEFAULT 0,
  extra TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX media_dive ON media(dive_id);

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
