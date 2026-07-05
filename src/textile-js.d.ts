declare module 'textile-js' {
  interface Textile {
    (input: string, options?: { breaks?: boolean }): string;
    parse(input: string, options?: { breaks?: boolean }): string;
  }
  const textile: Textile;
  export default textile;
}
