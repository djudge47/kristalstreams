export default async function handler(_req,res){res.setHeader('Cache-Control','private, no-store, max-age=0');return res.status(404).json({error:'Streaming login unavailable.'});}
