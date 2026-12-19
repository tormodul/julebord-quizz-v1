-- Votes are on one player's answer (answers.slot = that player's id for vote questions)
ALTER TABLE votes ADD COLUMN target TEXT;
