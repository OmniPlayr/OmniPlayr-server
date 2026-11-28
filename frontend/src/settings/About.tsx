import { ArrowDownToLine, ArrowRight, BookOpenText, CheckCircle2, Code2, RefreshCw, Server, TriangleAlert, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import toml from 'toml';
import playerIllustration from '../assets/images/releases/player.svg';
import api from '../modules/api';
import { getConfig } from '../modules/config';
import { closePopup, createPopup } from '../modules/PopupContext';
import { useReleaseChangelog } from '../ReleaseChangelog';
import '../styles/settings/About.css';

const repository = 'OmniPlayr/OmniPlayr-server';
const githubApi = `https://api.github.com/repos/${repository}`;

interface Version {
    year: number;
    month: number;
    bugfix: number;
    safeVersion: string;
    branch: string;
}

interface Contributor {
    id: number;
    login: string;
    avatar_url: string;
    html_url: string;
}

interface GithubInfo {
    backend: Version;
    frontend: Version;
    license: string;
    contributors: Contributor[];
}

function matchesUpdateBranch(info: GithubInfo | null, branch: string) {
    const suffix = branch === 'main' ? '-release' : '-dev';
    return [info?.backend, info?.frontend].every(version =>
        version?.branch === branch && typeof version.safeVersion === 'string' && version.safeVersion.endsWith(suffix)
    );
}

async function fetchGithub(branch: string, signal: AbortSignal): Promise<GithubInfo> {
    async function fetchJson(path: string) {
        const response = await fetch(`${githubApi}/${path}`, { signal });
        if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
        return response.json();
    }

    async function fetchFile(path: string) {
        const { content } = await fetchJson(`contents/${path}?ref=${encodeURIComponent(branch)}`);
        return new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g, '')), char => char.charCodeAt(0)));
    }

    const [backend, frontend, license, contributors] = await Promise.all([
        fetchFile('backend/config.json'),
        fetchFile('frontend/src/config/version.toml'),
        fetchFile('LICENSE'),
        fetchJson('contributors'),
    ]);

    const info = {
        backend: JSON.parse(backend),
        frontend: toml.parse(frontend).version.frontend,
        license,
        contributors,
    };
    if (!matchesUpdateBranch(info, branch)) throw new Error('Update versions belong to different branches');
    return info;
}

function isNewer(current: Version, available: Version) {
    if (available.branch !== current.branch) return true;
    if (available.year !== current.year) return available.year > current.year;
    if (available.month !== current.month) return available.month > current.month;
    return available.bugfix > current.bugfix;
}

function VersionCard({ title, current, available, icon: Icon }: {
    title: string;
    current: Version;
    available?: Version;
    icon: typeof Code2;
}) {
    const { t } = useTranslation();
    const update = available && isNewer(current, available);

    return (
        <div className="about-card about-version-card">
            <h3><Icon size={18} aria-hidden="true" />{title}</h3>
            <div className="about-version-line">
                <strong>{current.safeVersion}</strong>
                {update && <span className="about-available-version" aria-label={t('settings.about.update.available')}>
                    <ArrowRight size={14} aria-hidden="true" /> {available.safeVersion}
                </span>}
            </div>
        </div>
    );
}

function About({ updateAvailable, onRefreshCheck }: {
    updateAvailable: boolean;
    onRefreshCheck: () => void | Promise<void>;
}) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { version: changelogVersion, open: openChangelog, cover } = useReleaseChangelog({ allowDevPreview: true });
    const [server, setServer] = useState<Version | null>(null);
    const [github, setGithub] = useState<GithubInfo | null>(null);
    const [githubStale, setGithubStale] = useState(false);
    const [githubLoading, setGithubLoading] = useState(true);
    const [pending, setPending] = useState<'check' | 'install' | null>(null);
    const [updateError, setUpdateError] = useState(false);

    const frontendBranch = getConfig<string>('version.frontend.branch', 'main') ?? 'main';
    const frontend: Version = {
        safeVersion: getConfig<string>('version.frontend.safeVersion', '') ?? '',
        year: getConfig<number>('version.frontend.year', 0) ?? 0,
        month: getConfig<number>('version.frontend.month', 0) ?? 0,
        bugfix: getConfig<number>('version.frontend.bugfix', 0) ?? 0,
        branch: frontendBranch,
    };

    useEffect(() => {
        const controller = new AbortController();

        async function loadAbout() {
            const info = await api('/info/server').catch(() => null) as Version | null;
            if (controller.signal.aborted) return;
            if (info?.safeVersion) setServer(info);

            const branch = info?.branch ?? frontendBranch;
            const cacheKey = `omniplayr_github_info:${branch}`;
            try {
                const data = await fetchGithub(branch, controller.signal);
                if (controller.signal.aborted) return;
                setGithub(data);
                try {
                    localStorage.setItem(cacheKey, JSON.stringify(data));
                } catch {}
            } catch {
                if (controller.signal.aborted) return;
                setGithubStale(true);
                try {
                    const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as GithubInfo | null;
                    if (matchesUpdateBranch(cached, branch)) setGithub(cached);
                } catch {}
            } finally {
                if (!controller.signal.aborted) setGithubLoading(false);
            }
        }

        void loadAbout();
        return () => controller.abort();
    }, [frontendBranch]);

    const hasUpdate = updateAvailable || !!(github && !githubStale && (
        isNewer(frontend, github.frontend) || (server && isNewer(server, github.backend))
    ));
    let status = 'settings.about.update.up_to_date';
    if (hasUpdate) status = 'settings.about.update.available';
    else if (githubLoading) status = 'common.loading';
    else if (!server || !github || githubStale) status = 'settings.about.update.status_unknown';

    async function handleUpdate(install: boolean) {
        setPending(install ? 'install' : 'check');
        setUpdateError(false);
        try {
            if (install) {
                const result = await api('/update/apply', {}) as { error?: string; status?: string };
                if (result.status !== 'restarting') throw new Error(result.error);
                navigate('/updating');
            } else {
                await onRefreshCheck();
            }
        } catch {
            setUpdateError(true);
        } finally {
            setPending(null);
        }
    }

    function confirmUpdate() {
        const id = 'install-update';
        createPopup({
            id,
            title: t('settings.about.update.title'),
            content: <p>{t('settings.about.update.confirm')}</p>,
            close_button: true,
            buttons: [
                { label: t('common.cancel'), type: 'secondary', onClick: () => closePopup(id) },
                {
                    label: t('settings.about.update.install'),
                    type: 'primary',
                    onClick: () => {
                        closePopup(id);
                        void handleUpdate(true);
                    },
                },
            ],
        });
    }

    return (
        <div className="about-page">
            <section className="about-card about-hero">
                <div>
                    <h1>OmniPlayr</h1>
                    <p>{frontend.safeVersion}</p>
                    {changelogVersion && (
                        <button type="button" data-type="secondary" className="about-button" onClick={openChangelog}>
                            <BookOpenText size={17} aria-hidden="true" /> {t('changelog.current')}
                        </button>
                    )}
                </div>
                <img src={cover ?? playerIllustration} alt="" />
            </section>

            <section aria-labelledby="about-version-heading">
                <h2 className="about-heading" id="about-version-heading">{t('settings.about.version.title')}</h2>
                <div className="about-versions">
                    <VersionCard title="Frontend" current={frontend} available={github?.frontend} icon={Code2} />
                    {server && <VersionCard title="Backend" current={server} available={github?.backend} icon={Server} />}
                </div>
            </section>

            <section className="about-card about-update">
                <div>
                    <h2 className="about-heading">{t('settings.about.update.title')}</h2>
                    <p className="about-update-status" role="status">
                        {hasUpdate && <ArrowDownToLine size={15} aria-hidden="true" />}
                        {status.endsWith('up_to_date') && <CheckCircle2 size={15} aria-hidden="true" />}
                        {t(status)}
                    </p>
                    {updateError && <p role="alert" className="about-error">{t('settings.about.update.failed')}</p>}
                </div>
                <div className="about-update-actions">
                    <button type="button" data-type="secondary" className="about-button" disabled={pending !== null} onClick={() => void handleUpdate(false)}>
                        <RefreshCw size={16} aria-hidden="true" className={pending === 'check' ? 'about-spinning' : undefined} />
                        {t('settings.about.update.check')}
                    </button>
                    {hasUpdate && <button type="button" data-type="primary" className="about-button" disabled={pending !== null} onClick={confirmUpdate}>
                        {pending === 'install' ? <RefreshCw size={16} aria-hidden="true" className="about-spinning" />
                            : <ArrowDownToLine size={16} aria-hidden="true" />}
                        {t('settings.about.update.install')}
                    </button>}
                </div>
            </section>

            {githubStale && <div className="about-notice">
                <WifiOff size={18} aria-hidden="true" />
                {t(github ? 'settings.about.github_stale' : 'settings.about.github_unavailable')}
            </div>}
            {(server?.branch ?? frontendBranch) === 'dev' && <div className="about-notice">
                <TriangleAlert size={18} aria-hidden="true" />
                <span><Trans i18nKey="settings.about.dev_warning" components={{
                    github: <a href={`https://github.com/${repository}/issues`} target="_blank" rel="noreferrer" />,
                }} /></span>
            </div>}

            <div className="about-project">
                {github?.contributors.length ? (
                    <section className="about-card">
                        <h2 className="about-heading">{t('settings.about.contributors')}</h2>
                        <div className="about-contributors-list">
                            {github.contributors.map(contributor => (
                                <a key={contributor.id} className="about-contributor" href={contributor.html_url} target="_blank" rel="noreferrer">
                                    <img src={contributor.avatar_url} alt="" loading="lazy" width="34" height="34" />
                                    {contributor.login}
                                </a>
                            ))}
                        </div>
                    </section>
                ) : null}
                <section className="about-card about-license">
                    <h2 className="about-heading">{t('settings.about.license')}</h2>
                    {github?.license && <details>
                        <summary>MIT</summary>
                        <pre>{github.license}</pre>
                    </details>}
                    {!github?.license && <a href={`https://github.com/${repository}/blob/main/LICENSE`} target="_blank" rel="noreferrer">MIT</a>}
                </section>
            </div>
        </div>
    );
}

export default About;
