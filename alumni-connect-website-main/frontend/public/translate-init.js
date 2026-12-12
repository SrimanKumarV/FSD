window.googleTranslateElementInit = function googleTranslateElementInit() {
  if (window.google && window.google.translate && window.google.translate.TranslateElement) {
    new window.google.translate.TranslateElement(
      {
        pageLanguage: 'en',
        autoDisplay: false,
        includedLanguages:
          'en,es,fr,de,zh-CN,ja,hi,bn,te,mr,ta,ur,gu,kn,or,ml,pa,as,mai,sd,ne,sa,gom,doi,brx,ks,sat,ar,ru,pt,it,ko'
      },
      'google_translate_element'
    );
  }
};
