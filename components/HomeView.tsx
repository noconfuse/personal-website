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
      title: String(item.title),
      date: item.date,
      description: String(item.description ?? ''),
      readingTime: String(item.readingTime ?? ''),
      tags: item.tags,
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
  const config = getSiteConfig(locale);
  const description = locale === 'en'
    ? `${config.person.name} — independent developer in Shanghai. 10 years of development: web front-end, game front-end at Ximalaya, now indie. TypeScript, React, Vue, Cocos Creator, Electron, Tauri, AI Agent. Maker of FateMesh, SpaceRoam, Toolkit.`
    : `${config.person.name} — ${config.person.role}。10 年开发经验（Web 前端 / 游戏前端 / 独立开发），擅长 TypeScript、React、Vue、Cocos Creator、Electron、Tauri、AI Agent。独立打造 FateMesh（AI 命理智能体平台）、SpaceRoam（3D 漫游工具）等产品。`;
  return { ...sharedMetadataFields, ...buildMetadata(locale, locale === 'en' ? '/en' : '/', { title: `${config.person.name} — ${config.person.role}`, description }) };
}
