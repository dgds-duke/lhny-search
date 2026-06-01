export interface OrgRecord {
  name: string;
  url: string;
  phone: string | null;
  blurb: string;
  counties: string[];
  statewide: boolean;
}
export interface OrgsDirectory {
  topics: { id: number; name: string }[];
  issueUrlToTopicId: Record<string, number>;
  orgsByTopicId: Record<string, string[]>;
  orgs: Record<string, OrgRecord>;
}
export function resolveCounty(input: string | null | undefined): string;
export function inferTopic(
  results: { url: string }[],
  directory: OrgsDirectory,
): number | null;
export function selectOrgs(
  directory: OrgsDirectory,
  topicId: number | string | null,
  county: string | null | undefined,
  limit?: number,
): OrgRecord[];
export function countTopicOrgs(
  directory: OrgsDirectory,
  topicId: number | string | null,
): number;
