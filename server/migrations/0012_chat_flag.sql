INSERT INTO feature_flags (key, value) VALUES ('chat_enabled', 'true'::jsonb) ON CONFLICT (key) DO NOTHING;
