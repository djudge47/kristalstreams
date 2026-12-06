export default async function handler(_req,res){res.setHeader('Cache-Control','no-store');return res.status(503).json({code:'status_locked'});}
