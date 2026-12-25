import type {
  AnnotationAnchor,
  AnnotationCategory,
  AnnotationDeviceMode,
  AnnotationKind,
  AnnotationRoleTag,
  AnnotationStatus,
} from '@/lib/domain/annotation';
import type { UserRole } from '@/lib/domain/roles';

export type ApiResponse<T> = {
  success: boolean;
  message: string;
  data?: T;
};

export type ProductVersionItem = {
  id: number;
  version: string;
  title: string | null;
  remark: string | null;
  entryUrl: string;
  shareToken?: string | null;
  assetUrl?: string | null;
  status: string;
  isDefault: boolean;
  isLatest: boolean;
  downloadable: boolean;
  createdAt: string;
};

export type ProductListItem = {
  id: number;
  key: string;
  name: string;
  description: string | null;
  createdAt: string;
  publishedCount: number;
};

export type ProductDetail = ProductListItem & {
  versions: ProductVersionItem[];
};

export type UploadRecordItem = {
  id: number;
  productKey: string;
  version: string;
  fileName: string;
  fileSize: number;
  status: string;
  currentStep: string | null;
  progressPercent: number;
  logSummary: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  steps: BuildJobStepItem[];
};

export type BuildJobStepKey = 'extract' | 'install' | 'build' | 'normalize' | 'validate' | 'publish';

export type BuildJobStepItem = {
  key: BuildJobStepKey;
  label: string;
  status: string;
  message: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type BuildJobItem = {
  id: number;
  productKey: string;
  version: string;
  fileName: string;
  fileSize: number;
  status: string;
  currentStep: string | null;
  progressPercent: number;
  logSummary: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  steps: BuildJobStepItem[];
};

export type BuildJobListItem = BuildJobItem;

export type BuildJobLogStep = BuildJobStepKey;

export type BuildJobLogItem = {
  step: BuildJobLogStep;
  content: string;
  exists: boolean;
  updatedAt: string | null;
};

export type BuildJobLogStreamStep = Extract<BuildJobLogStep, 'install' | 'build'>;

export type BuildJobLogStreamSnapshotEvent = {
  type: 'snapshot';
  step: BuildJobLogStreamStep;
  content: string;
  exists: boolean;
  updatedAt: string | null;
};

export type BuildJobLogStreamChunkEvent = {
  type: 'chunk';
  step: BuildJobLogStreamStep;
  chunk: string;
  updatedAt: string;
};

export type BuildJobLogStreamStatusEvent = {
  type: 'status';
  step: BuildJobLogStreamStep;
  status: 'success' | 'failed';
  done: true;
  message?: string;
  updatedAt: string;
};

export type BuildJobLogStreamHeartbeatEvent = {
  type: 'heartbeat';
  step: BuildJobLogStreamStep;
  updatedAt: string;
};

export type BuildJobLogStreamEvent =
  | BuildJobLogStreamSnapshotEvent
  | BuildJobLogStreamChunkEvent
  | BuildJobLogStreamStatusEvent
  | BuildJobLogStreamHeartbeatEvent;

export type VersionAnnotationStats = {
  total: number;
  open: number;
  ownerNote: number;
};

export type ProductVersionManifest = {
  version: string;
  title: string | null;
  remark: string | null;
  entryUrl: string;
  shareToken?: string | null;
  assetUrl?: string | null;
  createdAt: string;
  isDefault: boolean;
  isLatest: boolean;
  annotationStats?: VersionAnnotationStats;
};

export type ManifestProduct = {
  key: string;
  name: string;
  description: string | null;
  defaultVersion: string | null;
  versions: ProductVersionManifest[];
  createdAt: string;
};

export type McpAuthorizedProductItem = {
  id: number;
  key: string;
  name: string;
};

export type McpApiKeyItem = {
  id: number;
  name: string;
  token: string;
  tokenPreview: string;
  expiresAt: string | null;
  createdAt: string;
  products: McpAuthorizedProductItem[];
};

export type SystemUserListItem = {
  id: string;
  email: string;
  name: string;
  image: string | null;
  role: UserRole;
  isEnvManaged: boolean;
  productCount: number;
  publishedVersionCount: number;
  mcpKeyCount: number;
  createdAt: string;
  updatedAt: string;
};

export type SystemUserListResponse = {
  items: SystemUserListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type SystemUserDetail = SystemUserListItem & {
  products: ProductListItem[];
  mcpKeys: McpApiKeyItem[];
  availableProducts: McpAuthorizedProductItem[];
};

export type AdminAuditLogItem = {
  id: number;
  actorId: string;
  actorEmail: string;
  actorName: string;
  action: string;
  targetUserId: string | null;
  targetType: string;
  targetId: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type AdminAuditLogListResponse = {
  items: AdminAuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type AnnotationPermissions = {
  canEdit: boolean;
  canDelete: boolean;
  canResolve: boolean;
  canToggleKind: boolean;
};

export type AnnotationReplyItem = {
  id: string;
  annotationId: string;
  content: string;
  authorName: string;
  authorAvatar: string | null;
  authorRoleTag: AnnotationRoleTag | null;
  isGuest: boolean;
  isOwner: boolean;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
};

export type AnnotationItem = {
  id: string;
  number: number;
  kind: AnnotationKind;
  category: AnnotationCategory;
  status: AnnotationStatus;
  content: string;
  pagePath: string;
  elementTag: string;
  elementText: string | null;
  anchor: AnnotationAnchor;
  viewportWidth: number;
  viewportHeight: number;
  deviceMode: AnnotationDeviceMode;
  authorName: string;
  authorAvatar: string | null;
  authorRoleTag: AnnotationRoleTag | null;
  isGuest: boolean;
  isOwner: boolean;
  resolvedByName: string | null;
  resolvedByIsGuest: boolean | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  replies: AnnotationReplyItem[];
  permissions: AnnotationPermissions;
};

export type ShareViewerContext = {
  token: string;
  shareUrl: string;
  assetUrl: string;
  productName: string;
  productKey?: string;
  version: string;
  versionTitle: string | null;
  versionRemark: string | null;
  allowComments: boolean;
  viewer: {
    isAuthenticated: boolean;
    isOwner: boolean;
    isAdmin: boolean;
    canManageShare: boolean;
    canCreateOwnerNote: boolean;
    displayName: string | null;
    avatar: string | null;
  };
};

export type ShareAnnotationsResponse = {
  items: AnnotationItem[];
  allowComments: boolean;
};

export type AnnotationManagementSort = 'newest' | 'updated' | 'number_asc' | 'most_replied';

export type AnnotationManagementVersionOption = {
  id: number;
  version: string;
  title: string | null;
  status: string;
  isDefault: boolean;
  shareToken: string | null;
  shareUrl: string | null;
  allowComments: boolean;
  annotationStats: {
    total: number;
    open: number;
    resolved: number;
    ownerNote: number;
  };
  createdAt: string;
};

export type AnnotationManagementStats = {
  total: number;
  open: number;
  resolved: number;
  ownerNote: number;
  pageCount: number;
  replyCount: number;
};

export type AnnotationManagementPagePathOption = {
  pagePath: string;
  count: number;
};

export type ProductAnnotationsManagementResponse = {
  product: {
    id: number;
    key: string;
    name: string;
    description: string | null;
  };
  versions: AnnotationManagementVersionOption[];
  selectedVersion: AnnotationManagementVersionOption | null;
  isReadOnlyArchive: boolean;
  stats: AnnotationManagementStats;
  pagePaths: AnnotationManagementPagePathOption[];
  items: AnnotationItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type BatchAnnotationAction = 'resolve' | 'reopen' | 'delete';

export type BatchAnnotationActionResponse = {
  action: BatchAnnotationAction;
  affectedCount: number;
};

export type UpdateVersionShareSettingsResponse = {
  version: string;
  shareToken: string;
  allowComments: boolean;
};
