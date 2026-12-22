CREATE TABLE sensitive_words (
    word       text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO sensitive_words (word) VALUES
    ('傻逼'),
    ('妈的'),
    ('操你'),
    ('他妈的'),
    ('狗日的'),
    ('法轮功'),
    ('六四事件'),
    ('fuck'),
    ('shit'),
    ('bitch'),
    ('nigger')
ON CONFLICT (word) DO NOTHING;
