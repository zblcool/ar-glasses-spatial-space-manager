import { readGeoTiff } from './geotiff';
import { readLandXml } from './landxml';
import { readPly, readPointText } from './points';
import { SiteSurface, type SiteGrid } from './surface';

export { SiteSurface } from './surface';

/** Read a survey file by its contents (and name): GeoTIFF, LandXML, PLY or text points. */
export async function parseSite(name: string, data: ArrayBuffer): Promise<SiteSurface> {
  if (data.byteLength < 8) throw new Error('the file is empty');
  const head = new Uint8Array(data, 0, Math.min(512, data.byteLength));
  const text = new TextDecoder().decode(head).trimStart();
  let grid: SiteGrid;
  if ((head[0] === 0x49 && head[1] === 0x49) || (head[0] === 0x4d && head[1] === 0x4d)) grid = await readGeoTiff(data);
  else if (text.startsWith('ply')) grid = readPly(data);
  else if (text.startsWith('<')) grid = readLandXml(data);
  else grid = readPointText(data, name);
  return new SiteSurface(name.replace(/\.[^.]+$/, ''), grid);
}
