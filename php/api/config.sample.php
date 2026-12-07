<?php
// Copy this file to the account's HOME folder (the folder that contains public_html, for example /home/youruser/) and name it gp-config.php.
// If you cannot put it there, name it config.php inside this api folder (the .htaccess here blocks it from the web).
// Type the real values yourself. Never send this file in chat or email.
return [
  'db_host' => 'localhost',
  'db_name' => 'hqsystem_sp',
  'db_user' => 'hqsystem_sp',
  'db_pass' => 'PUT-THE-DATABASE-PASSWORD-HERE',
  // Any long random text (20+ characters). Used once, on setup.php, to create the first admin.
  'setup_token' => 'PUT-A-LONG-RANDOM-TEXT-HERE',
];
