import { projectDisplayPath } from './projectPaths';

export const PROJECT_NAME_LIMIT = 120;
const PATH_LIMIT = 4096;

export interface ProjectEdit {
  previousName: string;
  name: string;
  path: string;
}

export function validProjectName(value: string) {
  return !!value.trim() && value.trim().length <= PROJECT_NAME_LIMIT && !/[\x00-\x1f\x7f]/u.test(value);
}

export function readProjectEdit(value: unknown): ProjectEdit {
  const edit = value as Partial<ProjectEdit> | undefined;
  if (!edit || typeof edit.name !== 'string' || !validProjectName(edit.name)
    || typeof edit.previousName !== 'string' || !edit.previousName || edit.previousName.length > PATH_LIMIT
    || typeof edit.path !== 'string' || !edit.path.trim() || edit.path.length > PATH_LIMIT
    || /[\x00-\x1f\x7f]/u.test(edit.path)) {
    throw new Error('client.conversation.couldNotSaveTheProjectPleaseTryAgain');
  }
  return { name: edit.name.trim(), path: projectDisplayPath(edit.path), previousName: edit.previousName };
}
