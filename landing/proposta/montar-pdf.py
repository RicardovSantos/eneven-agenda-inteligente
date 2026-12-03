"""Monta o PDF da proposta compatível com WhatsApp: cada página vira uma imagem JPEG (200 dpi, sRGB),
sem transparência nem efeitos vetoriais, e os links (WhatsApp, site, e-mail) ficam clicáveis por cima.
Uso: python3 montar-pdf.py <pasta com o-1.jpg..o-7.jpg> <saida.pdf>"""
import sys, os
from PIL import Image
from reportlab.pdfgen import canvas

pasta, saida = sys.argv[1], sys.argv[2]
W, H = 594.96, 841.92
nova = Image.open(os.path.join(os.path.dirname(__file__), "pagina-integracoes.png")).convert("RGB")
nova = nova.resize((1654, 2339), Image.LANCZOS)
nova_jpg = os.path.join(pasta, "nova.jpg"); nova.save(nova_jpg, quality=90, optimize=True, subsampling=0)

# ordem: 1-5 originais, página nova de integrações, depois "Com a cara do seu negócio" e "Planos"
ordem = [f"o-{i}.jpg" for i in range(1, 6)] + ["nova.jpg", "o-6.jpg", "o-7.jpg"]
c = canvas.Canvas(saida, pagesize=(W, H), pageCompression=1)
c.setTitle("Eneven Agenda · Proposta Comercial"); c.setAuthor("Eneven Tech"); c.setSubject("Proposta comercial do Eneven Agenda")
for i, nome in enumerate(ordem):
    c.drawImage(os.path.join(pasta, nome), 0, 0, W, H)
    if i == len(ordem) - 1:  # links da última página (caixas em pt, origem no topo)
        for (x0, y0, x1, y1, url) in [
            (77, 610, 210, 623, "https://wa.me/5511988240918"),
            (65, 636, 192, 648, "https://agendamento.eneven.com.br"),
            (65, 650, 195, 662, "mailto:atendimento@eneven.com.br"),
        ]:
            c.linkURL(url, (x0, H - y1, x1, H - y0), relative=0, thickness=0)
    c.showPage()
c.save()
