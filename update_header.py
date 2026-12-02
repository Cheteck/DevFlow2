import re

path = r'E:\Projets\devflow\src\shell\navigation\desktop-header.ts'
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

old_notif = '''      <button type="button" onclick="toggleMobileNotificationsSheet(this)" class="hidden lg:flex p-2 min-h-[36px] min-w-[36px] rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer relative" title="Notifications" aria-label="Afficher les notifications" aria-controls="mobile-notifications-sheet" aria-expanded="false">
        <span class="material-symbols-outlined text-lg" aria-hidden="true">notifications</span>
        ${isAnonymous ? "" : '<span class="notification-unread-badge absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-surface" aria-hidden="true"></span>'}
      </button>'''

new_notif = '''      <!-- Accessible Global Search -->
      <div class="hidden lg:flex items-center gap-2" role="search" aria-label="Recherche globale">
        <div class="relative flex items-center">
          <span class="material-symbols-outlined absolute left-2.5 text-on-surface-variant/60 text-base pointer-events-none" aria-hidden="true">search</span>
          <input
            type="search"
            id="global-search-input"
            placeholder="Rechercher..."
            class="pl-9 pr-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant/20 text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary/40 transition-all w-48 xl:w-64"
            aria-label="Saisir votre recherche"
          />
        </div>
      </div>

      <button type="button" onclick="toggleMobileNotificationsSheet(this)" class="hidden lg:flex p-2 min-h-[36px] min-w-[36px] rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer relative" title="Notifications" aria-label="Afficher les notifications" aria-controls="mobile-notifications-sheet" aria-expanded="false" role="button">
        <span class="material-symbols-outlined text-lg" aria-hidden="true">notifications</span>
        ${isAnonymous ? "" : '<span class="notification-unread-badge absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-surface" aria-hidden="true"></span>'}
      </button>'''

if old_notif in content:
    content = content.replace(old_notif, new_notif)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
    print("SUCCESS: Updated desktop-header.ts")
else:
    print("ERROR: old_notif not found")
