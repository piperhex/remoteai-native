export function messageMenuActions({ direct, block, blocked, profile, reference }: {
  direct?: () => void; block?: () => void; blocked?: boolean; profile?: () => void; reference?: boolean;
}) {
  return [
    { key: 'copy', label: 'client.lounge.copyMessage' },
    { key: 'reply', label: 'client.lounge.quoteReply' },
    ...(reference ? [{ key: 'reference', label: 'client.discovery.referenceInAgentHub' } as const] : []),
    ...(profile ? [{ key: 'profile', label: 'client.lounge.profile' } as const] : []),
    ...(direct ? [{ key: 'direct', label: 'client.lounge.directChat' } as const] : []),
    ...(block ? [{ key: 'block', label: blocked ? 'client.lounge.unblockUser' : 'client.lounge.blockUser' } as const] : []),
  ] as const;
}
