import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Bell, Pin, CheckCheck, ExternalLink, Loader2 } from "lucide-react";
import { formatDistanceToNow, format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/notifications")({
  component: NotificationsPage,
});

type Source = "announcement" | "notification" | "user";
type Item = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  source: Source;
  pinned?: boolean;
  audience?: string;
  channel?: string;
  link?: string;
  read?: boolean; // persisted (personal notifications only)
};
type Tab = "all" | "unread" | "personal" | "announcements" | "messages";

const PAGE = 30;

// Same per-user keys the bell uses, so both stay in sync.
const readKey = (uid?: string) => `notifications.readIds.${uid ?? "anon"}`;
const seenKey = (uid?: string) => `notifications.lastSeenAt.${uid ?? "anon"}`;
function getReadIds(uid?: string): Set<string> {
  try { return new Set((localStorage.getItem(readKey(uid)) ?? "").split(",").filter(Boolean)); } catch { return new Set(); }
}
function addReadIds(uid: string | undefined, ids: string[]) {
  try {
    const s = getReadIds(uid);
    ids.forEach((i) => s.add(i));
    localStorage.setItem(readKey(uid), Array.from(s).slice(-500).join(","));
  } catch { /* ignore */ }
}

function NotificationsPage() {
  const { user, isAdmin } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("all");
  const [shown, setShown] = useState(PAGE);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [readTick, setReadTick] = useState(0); // forces re-render after local read changes

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["notifications-page", user?.id, isAdmin],
    enabled: !!user,
    queryFn: async (): Promise<Item[]> => {
      const { data: schoolId } = await supabase.rpc("my_school_id");
      const [ann, log, personal] = await Promise.all([
        schoolId
          ? supabase.from("announcements").select("id,title,body,pinned,created_at,audience").eq("school_id", schoolId as any).order("created_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [] as any[] }),
        schoolId
          ? supabase.from("notifications_log").select("id,subject,body,created_at,channel").eq("school_id", schoolId as any).order("created_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [] as any[] }),
        (supabase as any).from("user_notifications").select("id,title,body,link,kind,read_at,created_at").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(100),
      ]);
      const a: Item[] = ((ann.data as any[]) ?? []).map((r) => ({ id: r.id, title: r.title, body: r.body ?? "", created_at: r.created_at, source: "announcement", pinned: r.pinned, audience: r.audience, link: "/announcements" }));
      const n: Item[] = ((log.data as any[]) ?? []).map((r) => ({ id: r.id, title: r.subject ?? "(no subject)", body: r.body ?? "", created_at: r.created_at, source: "notification", channel: r.channel }));
      const p: Item[] = ((personal.data as any[]) ?? []).map((r) => ({ id: r.id, title: r.title, body: r.body ?? "", created_at: r.created_at, source: "user", channel: r.kind, link: r.link ?? undefined, read: !!r.read_at }));
      return [...p, ...a, ...(isAdmin ? n : [])].sort((x, y) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime());
    },
  });

  const readIds = useMemo(() => getReadIds(user?.id), [user?.id, readTick, items]);
  const lastSeen = useMemo(() => Number(localStorage.getItem(seenKey(user?.id)) || 0), [user?.id, readTick]);
  const isRead = (i: Item) => (i.source === "user" ? !!i.read || readIds.has(i.id) : readIds.has(i.id) || new Date(i.created_at).getTime() <= lastSeen);

  const counts = useMemo(() => ({
    all: items.length,
    unread: items.filter((i) => !isRead(i)).length,
    personal: items.filter((i) => i.source === "user").length,
    announcements: items.filter((i) => i.source === "announcement").length,
    messages: items.filter((i) => i.source === "notification").length,
  }), [items, readIds, lastSeen]);

  const visible = useMemo(() => items.filter((i) => {
    if (tab === "unread") return !isRead(i);
    if (tab === "personal") return i.source === "user";
    if (tab === "announcements") return i.source === "announcement";
    if (tab === "messages") return i.source === "notification";
    return true;
  }), [items, tab, readIds, lastSeen]);

  async function persistRead(ids: string[]) {
    if (!ids.length) return;
    try { await (supabase as any).from("user_notifications").update({ read_at: new Date().toISOString() }).in("id", ids).is("read_at", null); } catch { /* non-fatal */ }
  }

  function markRead(list: Item[]) {
    addReadIds(user?.id, list.map((i) => i.id));
    persistRead(list.filter((i) => i.source === "user" && !i.read).map((i) => i.id));
    qc.setQueryData<Item[]>(["notifications-page", user?.id, isAdmin], (prev) => (prev ?? []).map((i) => (list.some((l) => l.id === i.id) && i.source === "user" ? { ...i, read: true } : i)));
    setReadTick((t) => t + 1);
  }

  function markAllRead() {
    localStorage.setItem(seenKey(user?.id), String(Date.now()));
    markRead(items);
  }

  function onItemClick(i: Item) {
    if (!isRead(i)) markRead([i]);
    setExpanded((cur) => (cur === `${i.source}-${i.id}` ? null : `${i.source}-${i.id}`));
  }

  function open(link: string) {
    if (link.startsWith("/")) router.history.push(link);
    else window.location.href = link;
  }

  const label: Record<Source, string> = { announcement: "Announcement", notification: "Message", user: "Alert" };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-3xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2"><Bell className="w-6 h-6" /> Notifications</h1>
          <p className="text-sm text-muted-foreground mt-1">Everything sent to you and your school, in one place.</p>
        </div>
        {counts.unread > 0 && (
          <Button variant="outline" size="sm" className="gap-1 shrink-0" onClick={markAllRead}>
            <CheckCheck className="w-4 h-4" /> Mark all read
          </Button>
        )}
      </div>

      <Tabs value={tab} onValueChange={(v) => { setTab(v as Tab); setShown(PAGE); }}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
          <TabsTrigger value="unread">Unread ({counts.unread})</TabsTrigger>
          <TabsTrigger value="personal">Alerts ({counts.personal})</TabsTrigger>
          <TabsTrigger value="announcements">Announcements ({counts.announcements})</TabsTrigger>
          {isAdmin && <TabsTrigger value="messages">Messages ({counts.messages})</TabsTrigger>}
        </TabsList>
      </Tabs>

      <Card className="overflow-hidden">
        {isLoading && <div className="p-10 grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}
        {!isLoading && visible.length === 0 && (
          <div className="p-10 text-center text-sm text-muted-foreground">{tab === "unread" ? "You're all caught up." : "Nothing here yet."}</div>
        )}
        {visible.slice(0, shown).map((n) => {
          const key = `${n.source}-${n.id}`;
          const read = isRead(n);
          const isOpen = expanded === key;
          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              onClick={() => onItemClick(n)}
              onKeyDown={(e) => e.key === "Enter" && onItemClick(n)}
              className={cn("px-4 py-3 border-b last:border-0 cursor-pointer hover:bg-muted/60 transition-colors", read ? "opacity-70" : "bg-primary/5")}
            >
              <div className="flex items-center gap-2">
                {!read && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
                {n.pinned && <Pin className="w-3.5 h-3.5 text-primary shrink-0" />}
                <span className="font-medium text-sm flex-1 min-w-0 truncate">{n.title}</span>
                <Badge variant="secondary" className="text-[10px] uppercase shrink-0">{n.channel && n.source !== "announcement" ? n.channel : label[n.source]}</Badge>
              </div>
              {n.body && <p className={cn("text-sm text-muted-foreground mt-1 whitespace-pre-wrap break-words", !isOpen && "line-clamp-2")}>{n.body}</p>}
              {isOpen && n.link && (
                <Button size="sm" variant="outline" className="h-7 text-xs gap-1 mt-2" onClick={(e) => { e.stopPropagation(); open(n.link!); }}>
                  <ExternalLink className="w-3 h-3" /> Open
                </Button>
              )}
              <div className="text-[11px] text-muted-foreground mt-1.5" title={format(new Date(n.created_at), "PPpp")}>
                {n.audience ? `${n.audience} · ` : ""}{formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
              </div>
            </div>
          );
        })}
      </Card>

      {visible.length > shown && (
        <div className="text-center">
          <Button variant="outline" onClick={() => setShown((s) => s + PAGE)}>Load more ({visible.length - shown} left)</Button>
        </div>
      )}
    </div>
  );
}
