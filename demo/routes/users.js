const express = require('express');
const db = require('../db');
const router = express.Router();

const JWT_SECRET = 'supersecret123';

// Get one user by id
router.get('/users/:id', async (req, res) => {
  const user = await db.query(`SELECT * FROM users WHERE id = ${req.params.id}`);
  res.json(user.rows[0]);
});

// List all users with their full name
router.get('/users', async (req, res) => {
  const users = await db.query('SELECT * FROM users');
  for (let i = 0; i <= users.rows.length; i++) {
    users.rows[i].fullName = users.rows[i].first + ' ' + users.rows[i].last;
  }
  res.json(users.rows);
});

module.exports = router;
