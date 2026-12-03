import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getItem, getItems } from '@/lib/content';
import { buildMetadata } from '@/lib/metadata';
import { parseArticle } from '@/components/room/article';
import ArticleBlocks from '@/components/room/ArticleBlocks';
import type { Locale } from '@/config/site';

type Params = { lang: string; slug: string };

function toLocale(lang: string): Locale {
  return lang === 'en' ? 'en' : 'zh';
}

function href(locale: Locale, path: string): string {
  return locale === 'en' ? `/en${path}` : path;
}

export function generateStaticParams() {
  return (['zh', 'en'] as const).flatMap((lang) => getItems('project', lang).map((item) => ({ lang, slug: item.slug })));
}

export function generateMetadata({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  const project = getItem('project', params.slug, locale);
  if (!project) return buildMetadata(locale, `/projects/${params.slug}`);
  return buildMetadata(
    locale,
    `/projects/${params.slug}`,
    {
      title: String(project.title),
      description: String(project.description ?? ''),
    },
    {
      zh: Boolean(getItem('project', params.slug, 'zh')),
      en: Boolean(getItem('project', params.slug, 'en')),
    },
  );
}

export default function ProjectPage({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  const project = getItem('project', params.slug, locale);
  if (!project) notFound();

  const blocks = parseArticle(project.content).filter((block, index) => {
    if (index !== 0) return true;
    return !(block.kind === 'h' && block.text.trim() === String(project.title).trim());
  });

  return (
    <main>
      <div className="wrap">
        <article className="article-page">
          <header className="article-head">
            <div className="eyebrow mono"><span className="eyebrow-dot" />{locale === 'en' ? 'PROJECT' : '作品'}</div>
            <h1>{String(project.title)}</h1>
            <p className="article-meta">
              {project.date}
              {project.tags && project.tags.length > 0 ? ` · ${project.tags.join(' / ')}` : ''}
            </p>
            {project.link || project.github ? (
              <div className="hero-links">
                {project.link ? (
                  <a className="button primary" href={String(project.link)} target="_blank" rel="noreferrer noopener">
                    {locale === 'en' ? 'Visit the project ↗' : '打开线上版本 ↗'}
                  </a>
                ) : null}
                {project.github ? (
                  <a className="button" href={String(project.github)} target="_blank" rel="noreferrer noopener">
                    {locale === 'en' ? 'Source ↗' : '看源码 ↗'}
                  </a>
                ) : null}
              </div>
            ) : null}
          </header>

          <div className="article-body">
            <ArticleBlocks blocks={blocks} />
          </div>

          <div className="hero-links">
            <Link className="button primary" href={href(locale, '/projects')}>{locale === 'en' ? '← All work' : '← 全部作品'}</Link>
            <Link className="button" href={href(locale, '/')}>{locale === 'en' ? 'Back to the room' : '回到那间屋子'}</Link>
          </div>
        </article>
      </div>
    </main>
  );
}
