CREATE TABLE votes (
  slug TEXT NOT NULL,
  voter TEXT NOT NULL,
  address TEXT NOT NULL,
  block TEXT NOT NULL,
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  day INTEGER NOT NULL,
  changes INTEGER NOT NULL,
  ticket TEXT NOT NULL,
  PRIMARY KEY (slug, voter)
) WITHOUT ROWID;
CREATE INDEX votes_address ON votes (slug, address, stars);
CREATE INDEX votes_block ON votes (slug, block);
-- sum and networks: the averages of all networks. votes: how many people voted.
CREATE TABLE totals (slug TEXT PRIMARY KEY, sum REAL NOT NULL, networks INTEGER NOT NULL, votes INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE daily (visitor TEXT PRIMARY KEY, n INTEGER NOT NULL, day INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX daily_day ON daily (day);
