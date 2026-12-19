import { basicPetUsage, decodePetUsage, PET_USAGE_READ, PET_USAGE_REFRESH,
  type PetUsageSnapshot, type PetUsageSource } from '../../companionPet/usage';
import { decodeUsageSummary } from '../usageSummary';
import { UNSUPPORTED_OPERATION } from '../connectionErrors';

type PetUsageOperation = typeof PET_USAGE_READ | typeof PET_USAGE_REFRESH;

function operationUnsupported(error: unknown) {
  return (error instanceof Error ? error.message : error) === UNSUPPORTED_OPERATION;
}

/** Negotiate optional pet usage capability independently of the ordinary usage summary. */
export function createRemotePetUsageClient(request: (operation: PetUsageOperation) => Promise<unknown>,
  readUsage: () => Promise<unknown>, generation: () => number): PetUsageSource {
  let legacyRead: number | undefined;
  let legacyRefresh: number | undefined;
  const basic = async () => basicPetUsage(decodeUsageSummary(await readUsage()));

  const read = async (): Promise<PetUsageSnapshot> => {
    const current = generation();
    if (legacyRead === current) return basic();
    try {
      return decodePetUsage(await request(PET_USAGE_READ));
    } catch (error) {
      if (!operationUnsupported(error) || generation() !== current) throw error;
      legacyRead = current;
      return basic();
    }
  };

  const refresh = async (): Promise<PetUsageSnapshot> => {
    const current = generation();
    if (legacyRead === current || legacyRefresh === current) return read();
    try {
      return decodePetUsage(await request(PET_USAGE_REFRESH));
    } catch (error) {
      if (!operationUnsupported(error) || generation() !== current) throw error;
      legacyRefresh = current;
      return read();
    }
  };

  return { read, refresh };
}
