declare module "embedded:worker" {
  const source: string;
  export default source;
}
declare module "embedded:core" {
  const source: string;
  export default source;
}
declare module "embedded:eng" {
  const data: Uint8Array<ArrayBuffer>;
  export default data;
}
