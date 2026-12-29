-- 2026-03 的四条无标题长帖（超过短帖 300 字素上限、从未发布到 Bluesky）提升为文章，
-- 标题取首行（#445 的首行是 Markdown 图片语法，使用人工确定的短标题）。
UPDATE `posts`
SET `kind` = 'article', `title` = '折叠功能测试'
WHERE `id` = 23 AND `parent_id` IS NULL AND (`title` IS NULL OR trim(`title`) = '');
--> statement-breakpoint
UPDATE `posts`
SET `kind` = 'article', `title` = 'わあ、た、大変だ！'
WHERE `id` = 35 AND `parent_id` IS NULL AND (`title` IS NULL OR trim(`title`) = '');
--> statement-breakpoint
UPDATE `posts`
SET `kind` = 'article', `title` = '本喵是一只天猫喵！'
WHERE `id` = 319 AND `parent_id` IS NULL AND (`title` IS NULL OR trim(`title`) = '');
--> statement-breakpoint
UPDATE `posts`
SET `kind` = 'article', `title` = '可不可以喝「可不可」？'
WHERE `id` = 445 AND `parent_id` IS NULL AND (`title` IS NULL OR trim(`title`) = '');
