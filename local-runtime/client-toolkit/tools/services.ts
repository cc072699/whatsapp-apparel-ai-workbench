export type AccountType = 'feishu' | 'local' | 'business';
export interface SearchAvatar { avatar_72?: string; avatar_240?: string; avatar_640?: string; avatar_origin?: string; }
export interface UserInfo { id: string; name: string; enName?: string; email?: string; avatar?: SearchAvatar | string; }
export interface DepartmentInfo { id: string; name: string; }
export interface ChatInfo { id: string; name: string; }

export async function searchUsers() { return { items: [] as UserInfo[], hasMore: false }; }
export async function getUsersByIds() { return [] as UserInfo[]; }
export async function searchDepartments() { return { items: [] as DepartmentInfo[], hasMore: false }; }
export async function getDepartmentsByIds() { return [] as DepartmentInfo[]; }
export async function searchChats() { return { items: [] as ChatInfo[], hasMore: false }; }
export async function getChatsByIds() { return [] as ChatInfo[]; }
export async function searchUserProfiles() { return { items: [] as UserInfo[], hasMore: false }; }
export async function getUserProfilesByIds() { return [] as UserInfo[]; }
export const getDefaultBucketId = () => 'local-samples';
