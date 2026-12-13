export function getDataloom() {
  return {
    storage: {
      from: (bucket: string) => ({
        upload: async (filePath: string) => ({ data: { path: filePath, bucket }, error: null }),
        createSignedUrl: async (filePath: string) => ({
          data: { signedUrl: `/api/local-files/${encodeURIComponent(bucket)}/${filePath}` },
          error: null,
        }),
      }),
    },
  };
}
