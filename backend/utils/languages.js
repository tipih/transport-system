const SUPPORTED_LANGUAGES = Object.freeze(['da', 'sv', 'pl', 'ar']);

function isSupportedLanguage(language) {
    return SUPPORTED_LANGUAGES.includes(language);
}

module.exports = {
    SUPPORTED_LANGUAGES,
    isSupportedLanguage
};
