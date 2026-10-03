const SUPPORTED_LANGUAGES = Object.freeze(['da', 'sv', 'pl', 'ar']);

// Checks whether a language code is one of the app's supported locales.
function isSupportedLanguage(language) {
    return SUPPORTED_LANGUAGES.includes(language);
}

module.exports = {
    SUPPORTED_LANGUAGES,
    isSupportedLanguage
};
