import type { Metadata } from 'next';
import RoomExperience, { type RoomPost, type RoomWork } from '@/components/room/RoomExperience';
import { getItem, getItems } from '@/lib/content';
import { getSiteConfig, type Locale } from '@/config/site';
import { buildMetadata, sharedMetadataFields } from '@/lib/metadata';

// 首页即房间：3088 年那间封闭的屋子，作品、手稿、关于都长在屋里
export function HomePage({ locale }: { locale: Locale }) {
  const config = getSiteConfig(locale);

  const works: RoomWork[] = getItems('project', locale).map((item) => {
    const full = getItem('project', item.slug, locale);
    return {
      slug: item.slug,
      title: String(item.title),
      year: item.date.slice(0, 4),
      description: String(item.description ?? ''),
      tags: item.tags,
      link: item.link,
      github: item.github,
      content: full ? full.content : '',
    };
  });

  const posts: RoomPost[] = getItems('post', locale).map((item) => {
    const full = getItem('post', item.slug, locale);
    return {
      slug: item.slug,
      title: String(item.title),
      date: item.date,
      description: String(item.description ?? ''),
      readingTime: String(item.readingTime ?? ''),
      tags: item.tags,
      category: String(item.category ?? ''),
      content: full ? full.content : '',
    };
  });

  return (
    <div className="room-page">
      <RoomExperience
        locale={locale}
        works={works}
        posts={posts}
        profile={{ intro: config.person.intro, facts: config.person.facts }}
        brand={config.brand.label}
        email={config.person.email}
      />

      {/*
        无障碍文字层：房间是 canvas，初始 HTML 里没有可读正文与链接，
        屏幕阅读器和搜索引擎都读不到。这里放一份与房间里一致的文字目录，
        用 sr-only 隐藏，不影响画面；内容必须是真实存在的作品与手稿，
        不做关键词堆砌。
      */}
      <section className="sr-only" aria-label={locale === 'en' ? 'Text version of this page' : '本页文字版'}>
        <h1>{locale === 'en' ? 'LuMaRen — Sector 07, 3088' : '鹿码人 · 3088 第七区'}</h1>
        <p>{config.person.intro}</p>
        <p>
          {locale === 'en'
            ? 'This page is an explorable room set in the year 3088: the sea has swallowed Sector 07, and an old apartment still keeps a caretaker unit named P-9. Works, notes and tools are found inside the room as objects. A text list follows.'
            : '这一页是一间发生在 3088 年的房间：海水漫过第七区，一间旧屋子还留着一台叫 P-9 的陪护机。作品、杂记与工具放在屋里，靠翻找物件逐渐被发现。下面是与屋里一致的文字目录。'}
        </p>

        <h2>{locale === 'en' ? 'Selected work' : '作品'}</h2>
        <ul>
          {works.map((work) => (
            <li key={`sr-work-${work.slug}`}>
              <a href={locale === 'en' ? `/en/projects/${work.slug}` : `/projects/${work.slug}`}>{work.title}</a>
              {work.description ? ` — ${work.description}` : ''}
            </li>
          ))}
        </ul>

        <h2>{locale === 'en' ? 'Notes' : '杂记'}</h2>
        <ul>
          {posts.map((post) => (
            <li key={`sr-post-${post.slug}`}>
              <a href={locale === 'en' ? `/en/posts/${post.slug}` : `/posts/${post.slug}`}>{post.title}</a>
              {post.description ? ` — ${post.description}` : ''}
            </li>
          ))}
        </ul>

        <p>
          {locale === 'en'
            ? 'All work is listed at /projects, all notes at /posts. Contact: '
            : '全部作品见 /projects，全部杂记见 /posts。联系邮箱：'}
          <a href={`mailto:${config.person.email}`}>{config.person.email}</a>
        </p>
      </section>

      <noscript>
        <div className="room-noscript">
          {/* 这里不放 h1：整页唯一的 h1 在上面文字层里，避免重复主标题 */}
          <p><strong>{locale === 'en' ? 'LuMaRen — Sector 07, 3088' : '鹿码人 · 3088 第七区'}</strong></p>
          <p>
            {locale === 'en'
              ? 'This room is rendered in 3D and needs JavaScript. You can still read the works at /projects and the notes at /posts.'
              : '这间屋子是 3D 渲染的，需要开启 JavaScript 才能进入。你也可以直接读作品 /projects 与杂记 /posts。'}
          </p>
        </div>
      </noscript>
    </div>
  );
}

export function homeMetadata(locale: Locale): Metadata {
  const title = locale === 'en'
    ? 'LuMaRen · Sector 07, 3088 — Works and Notes of an Indie Developer'
    : '鹿码人 · 3088 第七区 — 独立开发者的作品与手稿';
  const description = locale === 'en'
    ? 'In 3088, the sea swallowed Sector 07. LuMaRen left behind a sealed room, a caretaker unit P-9, and a room full of archives. Step in and read his works, notes and diary — an indie developer in Shanghai, ten years across web, games and AI agents, maker of FateMesh, SpaceRoam and a private AI knowledge base.'
    : '3088 年，海水漫过第七区。鹿码人留下一间屋子、一台陪护机 P-9 和满屋档案。翻他的作品、手稿与日记——上海独立开发者，十年 Web / 游戏 / AI Agent，做过 FateMesh、SpaceRoam、私有化 AI 知识库。';
  // path 传 '/'：buildMetadata 会按 locale 自行拼 /en，避免拼出 /en/en
  return { ...sharedMetadataFields, ...buildMetadata(locale, '/', { title, description }) };
}
