import { type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import '../styles/PinPopup.css';

export default function PinOverlay({ titleId, busy, onClose, children }: {
    titleId: string;
    busy?: boolean;
    onClose: () => void;
    children: ReactNode;
}) {
    const { t } = useTranslation();
    return createPortal(
        <div className="pin-popup" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            {children}
            <button type="button" className="pin-popup-close" aria-label={t('common.close')} disabled={busy} onClick={onClose}>
                <X aria-hidden="true" />
            </button>
        </div>,
        document.body,
    );
}
