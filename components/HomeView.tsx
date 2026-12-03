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
