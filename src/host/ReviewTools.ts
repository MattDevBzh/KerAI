import { NAVIGATION_READ_TOOLS } from '../shared/navigation';

export const reviewReaders = new Set([
  'studio_review_pr',
  'studio_git_branches',
  'studio_git_changes',
  'studio_git_diff',
  'studio_git_read',
  'studio_read_file',
  'studio_list_files',
  'studio_search',
  'studio_devops_inspect',
  'studio_devops_verify_test',
  'studio_read_personal_resource',
  ...NAVIGATION_READ_TOOLS,
]);
