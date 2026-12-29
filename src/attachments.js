const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = /^(image\/|video\/|text\/plain|application\/json|application\/pdf)/;
// Browsers often report no type for .log files, so text files are also accepted by extension.
const TEXT_EXTENSION = /\.(txt|log|json)$/i;

/** Why a file can't be attached to a bug, or '' when it can. */
export function attachmentProblem({ name, size, type }) {
    if (size > MAX_FILE_BYTES) return `${name} is over 10 MB`;
    if (!ALLOWED_TYPES.test(type) && !TEXT_EXTENSION.test(name)) return `${name} is not an image, video, PDF or text file`;
    return '';
}
