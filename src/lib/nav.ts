// User roles in the app.
export type Role = "admin" | "employee";

// Central list of sidebar menu items.
// `roles` controls which user types can see the item.
export type NavItem = {
  label: string;
  href: string;
  icon: string; // emoji for now; we can swap to real icons later
  roles: Role[];
};

export const navItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: "🏠", roles: ["admin", "employee"] },
  { label: "Students", href: "/students", icon: "🎓", roles: ["admin", "employee"] },
  { label: "My Students", href: "/my-students", icon: "📋", roles: ["admin", "employee"] },
  { label: "Annual Meeting", href: "/annual-meeting", icon: "📅", roles: ["admin", "employee"] },
  { label: "Video Call", href: "/video", icon: "📹", roles: ["admin", "employee"] },
  { label: "Webinars", href: "/webinars", icon: "🎙️", roles: ["admin", "employee"] },
  { label: "Lucky Draw", href: "/draw", icon: "🎲", roles: ["admin"] },
  { label: "Unified Exam", href: "/unified-exam", icon: "📝", roles: ["admin"] },
  { label: "Messages", href: "/messages", icon: "💬", roles: ["admin"] },
  { label: "Users", href: "/users", icon: "👥", roles: ["admin"] },
  { label: "Settings", href: "/settings", icon: "⚙️", roles: ["admin"] },
];
