const express = require('express');

const app = express();
app.use(express.urlencoded({ extended: false }));

require('./routes')(app);
require('./routes/legacy')(app);

app.listen(3000, () => console.log('listening'));
