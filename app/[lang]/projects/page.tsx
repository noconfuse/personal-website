import Link from 'next/link';
import { getItems } from '@/lib/content';
import { buildMetadata } from '@/lib/metadata';
import type { Locale } from '@/config/site';

type Params = { lang: string };

function toLocale(lang: string): Locale {
  return lang === 'en' ? 'en' : 'zh';
}

function href(locale: Locale, path: string): string {
  return locale === 'en' ? `/en${path}` : path;
}

export function generateMetadata({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  return buildMetadata(locale, '/projects', {
    title: locale === 'en' ? 'Work — LuMaRen' : '作品 — 鹿码人',
    description: locale === 'en'
      ? 'Products and client work: a private AI knowledge base, an AI divination platform, and tools built from 0 to 1.'
      : '从 0 到 1 的产品与客户项目：企业私有化 AI 知识库、AI 命理平台，以及几件自己常用的工具。',
  });
}

export default function ProjectsIndexPage({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  const projects = getItems('project', locale);

  return (
    <main>
      <div className="wrap">
        <section className="article-page">
          <div className="article-head">
            <div className="eyebrow mono"><span className="eyebrow-dot" />{locale === 'en' ? 'WORK' : '作品'}</div>
            <h1>{locale === 'en' ? 'Things I have built' : '做过的东西'}</h1>
            <p className="article-lead">
              {locale === 'en'
                ? 'From client projects to products of my own — each one started from a real, specific problem.'
                : '从客户项目到自己孵化的产品，每件都从一个具体而真实的问题开始。'}
            </p>
          </div>

          <ul className="entry-list">
            {projects.map((project) => (
              <li key={project.slug}>
                <Link href={href(locale, `/projects/${project.slug}`)}>
                  <span className="entry-date">{project.date}</span>
                  <strong>{String(project.title)}</strong>
                  {project.description ? <span className="entry-desc">{String(project.description)}</span> : null}
                  {project.tags && project.tags.length > 0 ? <span className="entry-tags">{project.tags.join(' / ')}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
          {projects.length === 0 ? <p className="entry-empty">{locale === 'en' ? 'Nothing here yet.' : '这里还空着。'}</p> : null}

          <div className="hero-links">
            <Link className="button" href={href(locale, '/')}>{locale === 'en' ? '← Back to the room' : '← 回到那间屋子'}</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
