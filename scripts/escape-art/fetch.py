import json,sys,os,urllib.request,concurrent.futures as cf
R=sys.argv[1]
def get(u):
    return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'asset-fetch/1.0'}),timeout=120).read()
K4="magnifying_glass_01 vintage_radio_transceiver vintage_spacecraft_instrument GothicCommode_01 fancy_picture_frame_02 ClassicConsole_01 utility_box_02 binder_notebook".split()
K2="GothicCabinet_01 wooden_bookshelf_worn book_encyclopedia_set_01 ArmChair_01 industrial_pipe_lamp vintage_grandfather_clock_01 brass_candleholders mantel_clock_01 vintage_suitcase wooden_ladder Lantern_01 old_drill_press bench_vice_01 metal_toolbox industrial_storage_cart hanging_industrial_lamp modular_industrial_pipes_01 steel_frame_shelves_03 Barrel_01 retro_multimeter power_box_01 round_wooden_table_01 vintage_oil_lamp metal_office_desk television_02 vintage_telephone_wall_clock industrial_wall_lamp metal_stool_01 WoodenTable_01 worn_metal_rack seadogs_compass metal_tool_chest vintage_microscope adjustable_wrench combination_wrench cross_pein_hammer can_rusted small_oil_can_01 old_military_compressor vintage_cabinet_01".split()
T="herringbone_parquet worn_plaster_wall dark_wooden_planks green_metal_rust metal_plate rusty_painted_metal hangar_concrete_floor concrete_wall_007 dark_wood brown_leather rusty_metal_02 walnut_veneer concrete_floor_worn_001 painted_metal_shutter".split()
jobs=[]
def plan(a,res):
    d=json.loads(get(f'https://api.polyhaven.com/files/{a}'))
    if a in T:
        out=[]
        for k in ('Diffuse','Rough','nor_gl','Metal'):
            if k in d:
                f=d[k]['2k']['jpg']; out.append((f['url'],f'tex/{a}/{k}.jpg'))
        return out
    g=d['gltf'][res]['gltf']; o=[(g['url'],f'm/{a}/{a}.gltf')]
    for p,i in g.get('include',{}).items(): o.append((i['url'],f'm/{a}/{p}'))
    return o
def dl(x):
    u,p=x; p=os.path.normpath(os.path.join(R,p))
    assert p.startswith(os.path.normpath(R))
    if os.path.exists(p): return 0
    b=get(u); os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'wb').write(b); return len(b)
with cf.ThreadPoolExecutor(12) as ex:
    fs=[ex.submit(plan,a,'4k') for a in K4]+[ex.submit(plan,a,'2k') for a in K2]+[ex.submit(plan,a,'2k') for a in T]
    for f in fs:
        try: jobs+=f.result()
        except Exception as e: print('ERR',e)
    n=0
    for r in ex.map(dl,jobs): n+=r
print(len(jobs),n/1e6,'MB')
for h in ('qwantani_night_puresky','rogland_clear_night','kloppenheim_07_puresky'):
    d=json.loads(get(f'https://api.polyhaven.com/files/{h}'))['hdri']['4k']['hdr']; print(h,dl((d['url'],f'hdr/{h}.hdr'))/1e6)
