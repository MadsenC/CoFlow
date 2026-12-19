// Database types for supabase-js.
// Hand-written to match supabase/migrations. Once a Supabase project is linked, regenerate with:
//   pnpm db:types
// and keep the named exports at the bottom of this file.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Table<Row, Required extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export type WorkspaceRole = "owner" | "editor" | "viewer";
export type RundownStatus = "draft" | "live" | "done";
export type ColumnType = "text" | "number" | "time" | "person" | "dropdown";
export type ItemKind = "item" | "header";
export type GuestView = "follow" | "timer" | "display";

export type Profile = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
};
export type Workspace = {
  id: string;
  name: string;
  plan: string;
  created_by: string | null;
  created_at: string;
};
export type WorkspaceMember = {
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  created_at: string;
};
export type WorkspaceInvite = {
  id: string;
  workspace_id: string;
  email: string;
  role: WorkspaceRole;
  invited_by: string | null;
  created_at: string;
};
export type Project = {
  id: string;
  workspace_id: string;
  name: string;
  event_date: string | null;
  venue: string | null;
  notes: string | null;
  time_zone: string;
  /** Path of the event logo in the event-files bucket. */
  logo_path: string | null;
  created_at: string;
  updated_at: string;
};
export type Rundown = {
  id: string;
  workspace_id: string;
  project_id: string;
  name: string;
  scheduled_start: string | null;
  target_end: string | null;
  status: RundownStatus;
  /** Listed as a starting point when creating a rundown anywhere in the workspace. */
  is_template: boolean;
  created_at: string;
  updated_at: string;
};
export type RundownColumn = {
  id: string;
  workspace_id: string;
  rundown_id: string;
  name: string;
  type: ColumnType;
  options: Json;
  width: number;
  position: string;
  hidden: boolean;
  created_at: string;
};
export type RundownItem = {
  id: string;
  workspace_id: string;
  rundown_id: string;
  position: string;
  kind: ItemKind;
  title: string;
  duration_seconds: number;
  notes: string;
  cells: Json;
  color: RowColor | null;
  hard_start: string | null;
  title_row: boolean;
  floated: boolean;
  locked: boolean;
  hidden: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};
export const ROW_COLORS = ["red", "orange", "yellow", "green", "blue", "purple", "gray"] as const;
export type RowColor = (typeof ROW_COLORS)[number];
export type RundownLiveState = {
  rundown_id: string;
  workspace_id: string;
  current_item_id: string | null;
  item_started_at: string | null;
  show_started_at: string | null;
  caller_id: string | null;
  accumulated_offset_seconds: number;
  /** Live state before the last cue, used by live_back to undo it. */
  undo_state: Json | null;
  updated_at: string;
};
export type GuestLink = {
  id: string;
  workspace_id: string;
  rundown_id: string;
  token: string;
  view: GuestView;
  label: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type EventCrew = {
  id: string;
  workspace_id: string;
  project_id: string;
  name: string;
  role: string;
  email: string;
  phone: string;
  notes: string;
  created_at: string;
};
export type EventFolder = {
  id: string;
  workspace_id: string;
  project_id: string;
  name: string;
  created_by: string | null;
  created_at: string;
};
export type EventFile = {
  id: string;
  workspace_id: string;
  project_id: string;
  folder_id: string | null;
  name: string;
  /** `<workspace_id>/<project_id>/<file>` in the event-files bucket. */
  storage_path: string;
  size_bytes: number;
  mime_type: string;
  uploaded_by: string | null;
  created_at: string;
};
/** Private storage bucket for event files and logos. */
export const EVENT_FILES_BUCKET = "event-files";

/** Shape returned by the guest_rundown(token) RPC. */
export type GuestRundown = {
  view: GuestView;
  rundown: Omit<Rundown, "workspace_id">;
  /** Added in 20261218120000_show_views.sql. */
  project: Pick<Project, "name" | "time_zone">;
  columns: Omit<RundownColumn, "workspace_id">[];
  items: Omit<RundownItem, "workspace_id" | "updated_by">[];
  live: Omit<RundownLiveState, "workspace_id" | "caller_id" | "undo_state"> | null;
};

/** Rows of admin_workspaces(). */
export type AdminWorkspaceSummary = Pick<Workspace, "id" | "name" | "plan" | "created_at"> & {
  members: number;
  invites: number;
  projects: number;
};
/** Shape of admin_workspace(ws). */
export type AdminWorkspace = Pick<Workspace, "id" | "name" | "plan" | "created_at"> & {
  members: { user_id: string; email: string; display_name: string | null; role: WorkspaceRole }[];
  invites: { email: string; role: WorkspaceRole }[];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, "id" | "email">;
      workspaces: Table<Workspace, "name">;
      workspace_members: Table<WorkspaceMember, "workspace_id" | "user_id">;
      workspace_invites: Table<WorkspaceInvite, "workspace_id" | "email">;
      projects: Table<Project, "workspace_id" | "name">;
      // workspace_id is filled from the parent row by a trigger.
      rundowns: Table<Rundown, "project_id" | "name">;
      rundown_columns: Table<RundownColumn, "rundown_id" | "name" | "position">;
      rundown_items: Table<RundownItem, "rundown_id" | "position">;
      rundown_live_state: Table<RundownLiveState, "rundown_id">;
      guest_links: Table<GuestLink, "rundown_id">;
      // 20261219080000_event_resources.sql; workspace_id is filled from the project by a trigger.
      event_crew: Table<EventCrew, "project_id" | "name">;
      event_folders: Table<EventFolder, "project_id" | "name">;
      event_files: Table<EventFile, "project_id" | "name" | "storage_path">;
    };
    Views: Record<never, never>;
    Functions: {
      create_workspace: { Args: { ws_name: string }; Returns: string };
      invite_member: {
        Args: { ws: string; invite_email: string; invite_role: WorkspaceRole };
        Returns: undefined;
      };
      guest_rundown: { Args: { link_token: string }; Returns: Json };
      duplicate_rundown: { Args: { src: string; new_name?: string; target_project?: string }; Returns: string };
      duplicate_project: { Args: { src: string; new_name?: string }; Returns: string };
      server_now: { Args: Record<string, never>; Returns: string };
      live_take_control: { Args: { rid: string }; Returns: RundownLiveState };
      live_release_control: { Args: { rid: string }; Returns: RundownLiveState };
      live_cue: { Args: { rid: string; target: string | null }; Returns: RundownLiveState };
      live_next: { Args: { rid: string }; Returns: RundownLiveState };
      live_back: { Args: { rid: string }; Returns: RundownLiveState };
      live_reset: { Args: { rid: string }; Returns: RundownLiveState };
      set_item_cell: { Args: { item_id: string; column_id: string; cell_value: Json }; Returns: boolean };
      workspace_role_of: { Args: { ws: string }; Returns: WorkspaceRole | null };
      is_member: { Args: { ws: string }; Returns: boolean };
      can_edit: { Args: { ws: string }; Returns: boolean };
      is_owner: { Args: { ws: string }; Returns: boolean };
      // Platform admin (20261219020000_platform_admin.sql). Reads return AdminWorkspaceSummary[] / AdminWorkspace.
      is_platform_admin: { Args: Record<string, never>; Returns: boolean };
      admin_workspaces: { Args: Record<string, never>; Returns: Json };
      admin_workspace: { Args: { ws: string }; Returns: Json };
      admin_create_workspace: { Args: { ws_name: string; owner_email: string; ws_plan?: string }; Returns: string };
      admin_update_workspace: { Args: { ws: string; ws_name: string; ws_plan: string }; Returns: undefined };
      admin_set_member: {
        Args: { ws: string; member_email: string; member_role: WorkspaceRole };
        Returns: undefined;
      };
      admin_remove_member: { Args: { ws: string; member_user: string | null; member_email: string | null }; Returns: undefined };
    };
    Enums: {
      workspace_role: WorkspaceRole;
      rundown_status: RundownStatus;
      column_type: ColumnType;
      item_kind: ItemKind;
      guest_view: GuestView;
    };
    CompositeTypes: Record<never, never>;
  };
};
