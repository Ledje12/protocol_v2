import { supabase } from "./supabaseClient.js";
import { useUnreadCounts } from "./unread.js";
import UnreadBadge from "./UnreadBadge.jsx";

/* Barre du bas : présente sur les écrans principaux, jamais en
   partie. Les compteurs « non lus » y vivent désormais. */

const ICONS = {
  home: (
    <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z" />
  ),
  library: (
    <>
      <path d="M4 19.5a2.5 2.5 0 0 1 2.5-2.5H20" />
      <path d="M6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3Z" />
    </>
  ),
  invitations: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4.5 7 7.5 6 7.5-6" />
    </>
  ),
  messages: <path d="M4 5.5h16v10.5H9.5L4 20z" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </>
  ),
};

const TABS = [
  { key: "home", path: "/", label: "Ce soir" },
  { key: "library", path: "/library", label: "Cartes" },
  { key: "invitations", path: "/invitations", label: "Invitations", count: "invitations" },
  { key: "messages", path: "/messages", label: "Messages", count: "messages" },
  { key: "settings", path: "/settings", label: "Réglages" },
];

export default function BottomNav({ active, navigate, userId }) {
  const unread = useUnreadCounts(supabase, userId);

  return (
    <nav className="bottom-nav" aria-label="Navigation">
      {TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={tab.key === active ? "is-active" : ""}
          aria-current={tab.key === active ? "page" : undefined}
          onClick={() => {
            if (tab.key !== active) {
              navigate(tab.path);
            }
          }}
        >
          <span className="bottom-nav-icon">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {ICONS[tab.key]}
            </svg>
            {tab.count && (
              <UnreadBadge count={unread[tab.count]} label={`${tab.label} non lus`} />
            )}
          </span>
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}
