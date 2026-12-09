export function exportLocalActorBackup(options: {storage: Pick<Storage, 'getItem'>; now?: ()=>Date; cryptoPort?: Crypto}): Promise<unknown>;
