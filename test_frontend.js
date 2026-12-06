import http from 'http';
http.get('http://localhost:3001/', res => {
  let b = '';
  res.on('data', c => b += c);
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    console.log('Len:', b.length);
    console.log('Has messages:', b.includes('messages'));
    console.log('Has send-button:', b.includes('send-button'));
    console.log('Has sidebar:', b.includes('sidebar'));
    console.log('Has main.js:', b.includes('main.js'));
    console.log('Has detail-panel:', b.includes('detail-panel'));
  });
});
