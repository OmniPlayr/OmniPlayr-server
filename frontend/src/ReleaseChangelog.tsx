import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import releaseNotes from './CHANGELOG.md?raw';
import api from './modules/api';
import { getConfig } from './modules/config';
import { closePopup, createPopup } from './modules/PopupContext';
import './styles/ReleaseChangelog.css';

const popupId = 'release-changelog';
const shownVersions = new Set<string>();
const repository = 'OmniPlayr/OmniPlayr-server';
const artwork = import.meta.glob<string>('./assets/images/releases/*.svg', {
    eager: true,
    query: '?url',
    import: 'default',
});

function parseSection(source: string) {
    const [heading, ...lines] = source.trim().split(/\r?\n/);
    const paragraphs: string[] = [];
    const entries: string[] = [];
    let image: string | undefined;

    for (const block of lines.join('\n').trim().split(/\n\s*\n/)) {
        if (!block) continue;
        const drawing = block.match(/^!\[[^\]]*\]\([^)]*\/([\w-]+\.svg)\)$/)
            ?? block.match(/^<img src="[^"]*\/([\w-]+\.svg)" alt="" width="\d+">$/);
        if (drawing) {
            image = artwork[`./assets/images/releases/${drawing[1]}`];
        } else if (block.startsWith('- ')) {
            entries.push(...block.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2)));
        } else {
            paragraphs.push(block.replaceAll('\n', ' '));
        }
    }

    return { heading, paragraphs, entries, image };
}

function parseNotes(source: string) {
    if (!source.trimStart().startsWith('# ')) return undefined;
    const [intro, ...sections] = source.trimStart().slice(2).split(/^## /m).map(parseSection);
    return intro.heading && sections.length ? { intro, sections } : undefined;
}

const bundledNotes = parseNotes(releaseNotes);

async function fetchPublishedNotes(version: string, signal: AbortSignal) {
    const server = await api('/info/server') as { branch?: string; safeVersion?: string } | null;
    if (signal.aborted || server?.branch !== 'main' || !server.safeVersion) return;

    // The release workflow puts both version strings in the tag.
    const tag = `main-backend-${server.safeVersion}_frontend-${version}`;
    const tagPath = encodeURIComponent(tag);
    const response = await fetch(`https://api.github.com/repos/${repository}/releases/tags/${tagPath}`, { signal });
    if (!response.ok) return;

    const release = await response.json();
    if (release.tag_name !== tag || release.draft || release.prerelease || typeof release.body !== 'string') return;
    const notes = parseNotes(release.body);
    if (notes) return { notes, url: `https://github.com/${repository}/releases/tag/${tagPath}` };
}

function ReleaseNotes({ version, usePublishedNotes }: { version: string; usePublishedNotes: boolean }) {
    const { t } = useTranslation();
    const [published, setPublished] = useState<Awaited<ReturnType<typeof fetchPublishedNotes>>>();

    useEffect(() => {
        if (!usePublishedNotes) return;
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 5000);
        fetchPublishedNotes(version, controller.signal).then(notes => {
            if (!controller.signal.aborted && notes) setPublished(notes);
        }).catch(() => {}).finally(() => window.clearTimeout(timeout));

        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [version, usePublishedNotes]);

    const notes = published?.notes ?? bundledNotes;
    if (!notes) return null;

    return (
        <article className="release-changelog">
            <header className="release-changelog-intro">
                <p className="release-changelog-version">OmniPlayr {version.replace(/-release$/, '')}</p>
                <h2>{notes.intro.heading}</h2>
                {notes.intro.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
                {notes.intro.image && <img className="release-changelog-cover" src={notes.intro.image} alt="" />}
            </header>
            {notes.sections.map(({ heading, paragraphs, entries, image }) => (
                <section className="release-changelog-section" key={heading}>
                    <h3>{heading}</h3>
                    {image && <img src={image} alt="" />}
                    {paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
                    {entries.length > 0 && <ul>{entries.map(entry => <li key={entry}>{entry}</li>)}</ul>}
                </section>
            ))}
            {published && <a className="release-changelog-link" href={published.url} target="_blank" rel="noreferrer">
                {t('changelog.github')}
            </a>}
        </article>
    );
}

export function useReleaseChangelog({ allowDevPreview = false } = {}) {
    const { t } = useTranslation();
    const branch = getConfig<string>('version.frontend.branch');
    const usePublishedNotes = branch === 'main';
    const version = bundledNotes && (usePublishedNotes || (allowDevPreview && branch === 'dev'))
        ? getConfig<string>('version.frontend.safeVersion')
        : undefined;

    const open = useCallback(() => {
        if (!version) return;
        createPopup({
            id: popupId,
            title: t('changelog.title'),
            close_button: true,
            mobileFullscreen: true,
            scrollableBody: true,
            content: <ReleaseNotes version={version} usePublishedNotes={usePublishedNotes} />,
            buttons: [{
                label: t('common.close'),
                type: 'primary',
                onClick: () => closePopup(popupId),
            }],
        });
    }, [t, version, usePublishedNotes]);

    return { version, open, cover: version ? bundledNotes?.intro.image : undefined };
}

export function ReleaseChangelogOnLaunch() {
    const { version, open } = useReleaseChangelog();

    useEffect(() => {
        if (!version || shownVersions.has(version)) return;
        const key = `omniplayr:changelog:${version}`;
        try {
            if (localStorage.getItem(key)) return;
        } catch {
            // Keep the once-per-session behavior if storage is blocked.
        }

        shownVersions.add(version);
        open();
        try {
            localStorage.setItem(key, '1');
        } catch {}
    }, [version, open]);

    return null;
}
