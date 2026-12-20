import { NotificationBell } from "./notification-bell";

import { NotificationList } from "@/components/ui/notification-list";
import { getNotificationMenuSummary } from "@/lib/notifications/store";

type NotificationMenuProps = {
  userId: string;
};

export async function NotificationMenu({ userId }: NotificationMenuProps) {
  const { notifications, unreadCount } = await Promise.race([
    getNotificationMenuSummary(userId, 5),
    new Promise<{ notifications: []; unreadCount: number }>((resolve) => {
      setTimeout(() => resolve({ notifications: [], unreadCount: 0 }), 1200);
    }),
  ]).catch(() => ({ notifications: [], unreadCount: 0 }));
  return <NotificationBell activity={unreadCount}>
    {!!notifications.length && <NotificationList notifications={notifications} compact />}
  </NotificationBell>;
}
