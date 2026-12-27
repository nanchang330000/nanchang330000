import type { ContentPack, Manifest } from './contentTypes';
import { generateInfillBuildings, type InfillBuilding } from './infill';
import { scatterLanduseTrees, type LanduseDoc } from './landuse';
import type { TreeSpot } from './scenery';

interface LanduseWorkerRequest {
  manifest: Manifest;
  content: ContentPack;
  doc: LanduseDoc;
  existingTrees: TreeSpot[];
  maxTrees: number;
}

interface LanduseWorkerResponse {
  ok: boolean;
  infill?: InfillBuilding[];
  spots?: TreeSpot[];
  error?: string;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<LanduseWorkerRequest>) => void) | null;
  postMessage(message: LanduseWorkerResponse): void;
};

scope.onmessage = (event) => {
  try {
    const { manifest, content, doc, existingTrees, maxTrees } = event.data;
    const infill = generateInfillBuildings(manifest, doc, content);
    const spots = scatterLanduseTrees(manifest, doc, existingTrees, maxTrees, infill, content.landmarks);
    scope.postMessage({ ok: true, infill, spots });
  } catch (err) {
    scope.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
