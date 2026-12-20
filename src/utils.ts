export function decodeHtmlEntities(text: string): string {
  
  const entities: { [key: string]: string } = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&apos;': "'",
    '&#39;': "'",
    '&#x27;': "'",
    '&#x60;': '`',
    '&nbsp;': ' '
  };

  return text.replace(/&[#\w-]+;/g, (entity) => {
    if (entities[entity]) return entities[entity];
    
    // Handle numeric entities
    if (entity.startsWith('&#')) {
      const code = entity.startsWith('&#x') 
        ? parseInt(entity.slice(3, -1), 16) 
        : parseInt(entity.slice(2, -1), 10);
      
      if (!isNaN(code)) {
        return String.fromCharCode(code);
      }
    }
    
    return entity;
  });
}

// folder_idを0埋め8桁の文字列から数値に変換するヘルパー関数
export function parseFolderId(folderIdParam: string): number | null {
  // 8桁の数字かチェック
  if (!/^\d{8}$/.test(folderIdParam)) {
    return null;
  }
  return parseInt(folderIdParam, 10);
}

// 数値のfolder_idを0埋め8桁の文字列に変換するヘルパー関数
export function formatFolderId(folderId: number): string {
  return folderId.toString().padStart(8, '0');
}
