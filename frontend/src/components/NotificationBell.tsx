import { useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { Popover } from 'radix-ui';
import { Bell, BellOff, CircleAlert, CircleCheck, Info, Loader2 } from 'lucide-react';
import { clearNotices, getNotices, markNoticesRead, subscribeNotices } from '../services/notices';
import { relativeTime } from '../utils/format';

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info };

interface NotificationBellProps {
  busyDocsCount: number;
  failedDocsCount: number;
  /** Called when something in the list opens a page (closes the sidebar on phones). */
  onOpened: () => void;
}

/** The bell in the sidebar: rings when something happens and lists what happened in this visit. */
export default function NotificationBell({ busyDocsCount, failedDocsCount, onOpened }: NotificationBellProps) {
  const navigate = useNavigate();
  const notices = useSyncExternalStore(subscribeNotices, getNotices);
  const [open, setOpen] = useState(false);
  // While the list is open, what was new when it opened keeps its mark.
  const [newestSeen, setNewestSeen] = useState(0);
  const unread = notices.filter((n) => !n.read).length;
  const newest = notices[0]?.id ?? 0;

  const change = (next: boolean) => {
    if (next) setNewestSeen(notices.find((n) => n.read)?.id ?? 0);
    setOpen(next);
    markNoticesRead();
  };
  const go = (action: () => void) => {
    change(false);
    action();
    onOpened();
  };
  const files = (count: number) => `${count} ${count === 1 ? 'document' : 'documents'}`;

  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="ws-icon-btn bell"
          aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
          title="Notifications"
        >
          {/* A new key starts the ring again for every new notice. */}
          <span key={newest} className={unread ? 'bell__icon is-ringing' : 'bell__icon'}>
            <Bell size={16} aria-hidden="true" />
          </span>
          {unread > 0 ? (
            <span className="bell__count" aria-hidden="true">
              {unread > 9 ? '9+' : unread}
            </span>
          ) : (
            (busyDocsCount > 0 || failedDocsCount > 0) && <span className="ws-icon-btn__dot" />
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="bell-panel" align="start" sideOffset={8} collisionPadding={10} aria-label="Notifications">
          <div className="bell-panel__head">
            <strong>Notifications</strong>
            {notices.length > 0 && (
              <button type="button" onClick={clearNotices}>
                Clear all
              </button>
            )}
          </div>

          {(busyDocsCount > 0 || failedDocsCount > 0) && (
            <button type="button" className="bell-panel__docs" onClick={() => go(() => navigate('/documents'))}>
              {failedDocsCount > 0 ? <CircleAlert size={15} aria-hidden="true" /> : <Loader2 size={15} aria-hidden="true" />}
              <span>
                {[busyDocsCount > 0 && `${files(busyDocsCount)} processing`, failedDocsCount > 0 && `${files(failedDocsCount)} failed`]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </button>
          )}

          {notices.length === 0 ? (
            <div className="bell-panel__empty">
              <BellOff size={20} aria-hidden="true" />
              <p>Nothing new</p>
              <span>Uploads, ready files and problems will show here.</span>
            </div>
          ) : (
            <ul className="bell-panel__list">
              {notices.map((notice) => {
                const Icon = ICONS[notice.tone];
                const body = (
                  <>
                    <Icon size={16} className={`bell-item__icon bell-item__icon--${notice.tone}`} aria-hidden="true" />
                    <span className="bell-item__text">
                      <strong>{notice.title}</strong>
                      {notice.message && <span>{notice.message}</span>}
                    </span>
                    <time dateTime={notice.at}>{relativeTime(notice.at)}</time>
                  </>
                );
                const className = `bell-item${notice.id > newestSeen ? ' is-new' : ''}`;
                return (
                  <li key={notice.id}>
                    {notice.onOpen ? (
                      <button type="button" className={className} onClick={() => go(notice.onOpen!)}>
                        {body}
                      </button>
                    ) : (
                      <div className={className}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
