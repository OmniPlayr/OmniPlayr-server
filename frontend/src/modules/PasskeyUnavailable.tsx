import { useTranslation } from 'react-i18next';
import { passkeyLocalhostUrl } from './passkeys';

export default function PasskeyUnavailable() {
    const { t } = useTranslation();
    const localhostUrl = passkeyLocalhostUrl();
    return localhostUrl ? (
        <a className="link" href={localhostUrl}>{t('login.passkey.open-localhost')}</a>
    ) : t('login.passkey.unavailable');
}
