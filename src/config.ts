export type AmigoAuthTokenProvider = () => string | null | undefined;

export interface AmigoFormConfig {
  /**
   * Base URL where forms are hosted.
   * Example: "http://3.6.68.94/services/form-builder/forms"
   */
  apiBaseUrl: string;

  endpoints?: {
    /**
     * Build the path for GET form by id.
     * Default: (id) => `/${id}`
     */
    getFormById?: (id: string) => string;
  };
}
