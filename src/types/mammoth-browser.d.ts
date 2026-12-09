declare module 'mammoth/mammoth.browser' {
  export interface MammothHtmlResult {
    value: string;
    messages: Array<{ type: string; message: string }>;
  }

  export interface MammothBrowserApi {
    convertToHtml(
      input: { arrayBuffer: ArrayBuffer },
      options?: Record<string, unknown>
    ): Promise<MammothHtmlResult>;
    images: {
      imgElement(
        handler: (image: unknown) => Promise<{ src: string }>
      ): unknown;
    };
  }

  const mammoth: MammothBrowserApi;
  export default mammoth;
  export const convertToHtml: MammothBrowserApi['convertToHtml'];
  export const images: MammothBrowserApi['images'];
}
