export type ExploreSandbox = {
  mounts: { hostPath: string; sandboxPath: string; readonly: boolean }[];
};

export const readOnlySandbox = (hubFolder: string): ExploreSandbox => ({
  mounts: [{ hostPath: hubFolder, sandboxPath: hubFolder, readonly: true }],
});
