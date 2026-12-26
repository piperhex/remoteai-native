export interface EditableResource {
  beforeDiscard?: (proceed: () => void) => void;
}

/** Closing multiple tabs is all-or-nothing. Wait for each unsaved editor before releasing any files. */
export function discardResources(resources: (EditableResource | undefined)[], proceed: () => void) {
  const guards = resources.flatMap(resource => resource?.beforeDiscard ?? []);
  const next = () => {
    const guard = guards.shift();
    if (guard) guard(next);
    else proceed();
  };
  next();
}
