import {
  Compass,
  Database,
  Home,
  Library,
  Plug,
  Puzzle,
  Settings,
  Trophy,
} from "lucide-react";

import { SidebarDownloadIcon } from "./sidebar-download-icon";

export type SidebarRouteGroup = "discover" | "manage" | "system";

export const routes: {
  path: string;
  nameKey: string;
  group: SidebarRouteGroup;
  render: () => React.ReactNode;
  isGlobalLeaderboards?: boolean;
}[] = [
  {
    path: "/",
    nameKey: "home",
    group: "discover",
    render: () => <Home size={16} strokeWidth={1.8} />,
  },
  {
    path: "/catalogue",
    nameKey: "catalogue",
    group: "discover",
    render: () => <Compass size={16} strokeWidth={1.8} />,
  },
  {
    path: "/library",
    nameKey: "library",
    group: "discover",
    render: () => <Library size={16} strokeWidth={1.8} />,
  },
  {
    path: "/downloads",
    nameKey: "downloads",
    group: "manage",
    render: () => <SidebarDownloadIcon />,
  },
  {
    path: "/settings?tab=plugins",
    nameKey: "extensions",
    group: "manage",
    render: () => <Puzzle size={16} strokeWidth={1.8} />,
  },
  {
    path: "/settings?tab=integrations",
    nameKey: "integrations",
    group: "manage",
    render: () => <Plug size={16} strokeWidth={1.8} />,
  },
  {
    path: "/settings?tab=download_sources",
    nameKey: "download_sources",
    group: "manage",
    render: () => <Database size={16} strokeWidth={1.8} />,
  },
  {
    path: "/leaderboards",
    nameKey: "leaderboards",
    group: "system",
    isGlobalLeaderboards: true,
    render: () => <Trophy size={16} strokeWidth={1.8} />,
  },
  {
    path: "/settings?tab=general",
    nameKey: "settings",
    group: "system",
    render: () => <Settings size={16} strokeWidth={1.8} />,
  },
];

export const SIDEBAR_ROUTE_GROUPS: Record<SidebarRouteGroup, string> = {
  discover: "nav_discover",
  manage: "nav_manage",
  system: "nav_system",
};
