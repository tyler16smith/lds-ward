/** Reads typed values out of a submitted form. */
export function read(form: FormData) {
  const text = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  return {
    text,
    /** A number, or null if the field was left blank. */
    number: (name: string) => (text(name).trim() ? Number(text(name)) : null),
    checked: (name: string) => form.get(name) === 'on',
    choice: <T extends string>(name: string) => text(name) as T,
  }
}
